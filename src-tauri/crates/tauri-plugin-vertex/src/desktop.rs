//! The palette over other apps (UX9): one small window for the whole app, summoned by keys the user chose for every app
//! or from a menu. It reaches no workspace. What's typed goes to the session windows, each searches its own workspace
//! and answers, and the row chosen runs there. All of it travels over channels, never events, which any window can
//! listen to. A search ends with the next one, when the palette hides, and for a window that closes or reloads: a row
//! of an ended search runs nothing.

use crate::api::SESSION_WINDOW_PREFIX;
use crate::state::AppState;
use crate::windows::WindowPlan;
use serde::Serialize;
use serde_json::{json, Value};
use std::collections::HashMap;
use std::sync::{Mutex, MutexGuard, PoisonError};
use std::time::{Duration, Instant};
use tauri::ipc::Channel;
use tauri::{AppHandle, Manager, Runtime, Webview, WebviewWindow};
use tauri_plugin_global_shortcut::{GlobalShortcut, ShortcutState};

pub const DESKTOP_WINDOW: &str = "desktop";
/// The palette plugin, and its command whose keys work in every app (`DESKTOP_COMMAND` in `shared/constants/app.ts`).
const PLUGIN: &str = "palette";
const COMMAND: &str = "palette:desktop";
/// The palette and the room its shadow and menus take.
const SIZE: (f64, f64) = (740.0, 600.0);
/// How far down the display the palette's own top edge is, and the room above it in the window.
const DOWN: f64 = 0.18;
const ABOVE: f64 = 40.0;
/// How long typing pauses before the text of notes is searched: each search reads every note.
const PAUSE: Duration = Duration::from_millis(120);
const ANSWER_MAX: usize = 256 * 1024;
/// A window's answers to one search: its notes' names, then their text.
const ANSWERS: usize = 2;

struct Search {
    id: String,
    /// The session windows asked, and how often each has answered.
    asked: HashMap<String, usize>,
}

/// The keys asked of the system, and why it refused them.
#[derive(Clone, Default, PartialEq, Serialize)]
pub struct Keys {
    keys: Option<String>,
    error: Option<String>,
}

#[derive(Default)]
struct State {
    /// The palette's page, once it listens.
    page: Option<Channel<Value>>,
    /// Summoned before its page was there, with what to look for.
    wanted: Option<String>,
    shown: bool,
    /// When it last went because something else got the keyboard.
    left: Option<Instant>,
    /// The session windows that answer, by label.
    serving: HashMap<String, Channel<Value>>,
    search: Option<Search>,
    keys: Keys,
}

#[derive(Default)]
pub(crate) struct Desktop {
    state: Mutex<State>,
    opening: tokio::sync::Mutex<()>,
}

/// Never held across a call into the UI thread, whose events come back here.
fn state<'a, R: Runtime>(app: &'a AppHandle<R>) -> MutexGuard<'a, State> {
    app.state::<Desktop>().inner().state.lock().unwrap_or_else(PoisonError::into_inner)
}

impl State {
    fn tell(&self, message: Value) {
        if let Some(page) = &self.page {
            let _ = page.send(message);
        }
    }

    fn ask(&self, message: &Value) {
        for label in self.search.iter().flat_map(|search| search.asked.keys()) {
            if let Some(window) = self.serving.get(label) {
                let _ = window.send(message.clone());
            }
        }
    }

    /// Ends the search before it and asks the workspaces open now, or `only` one. Returns the sessions asked.
    fn begin(&mut self, id: &str, query: &str, only: Option<&str>) -> Result<Vec<String>, String> {
        if !self.shown {
            return Err("the palette is hidden".into());
        }
        self.end();
        let only = only.map(|uuid| format!("{SESSION_WINDOW_PREFIX}{uuid}"));
        let asked: HashMap<String, usize> = self.serving.keys().filter(|label| only.as_ref().is_none_or(|only| only == *label)).map(|label| (label.clone(), 0)).collect();
        let sessions = asked.keys().filter_map(|label| label.strip_prefix(SESSION_WINDOW_PREFIX)).map(str::to_owned).collect();
        self.search = Some(Search { id: id.to_owned(), asked });
        self.ask(&json!({"kind": "search", "search": id, "query": query}));
        Ok(sessions)
    }

    /// The names are found at once; the text only once typing pauses.
    fn paused(&self, id: &str) {
        if self.search.as_ref().is_some_and(|search| search.id == id) {
            self.ask(&json!({"kind": "text", "search": id}));
        }
    }

    /// Passes on what the window `label` found, named by its label and not by what it says.
    fn answer(&mut self, label: &str, id: &str, answer: Value) -> Result<(), String> {
        let search = self.search.as_mut().filter(|search| search.id == id).ok_or("that search is over")?;
        let answers = search.asked.get_mut(label).ok_or("this window wasn't asked")?;
        if *answers == ANSWERS || answer.to_string().len() > ANSWER_MAX {
            return Err("too much of an answer".into());
        }
        *answers += 1;
        self.tell(json!({"kind": "answer", "search": id, "session": label.strip_prefix(SESSION_WINDOW_PREFIX), "answer": answer}));
        Ok(())
    }

    /// Has the window `label` run a row it found for the search on screen.
    fn run(&self, label: &str, id: &str, row: &str) -> Result<(), String> {
        let answered = self.search.as_ref().filter(|search| search.id == id).and_then(|search| search.asked.get(label)).is_some_and(|answers| *answers > 0);
        let window = self.serving.get(label).filter(|_| answered).ok_or("that result is gone")?;
        window.send(json!({"kind": "run", "search": id, "row": row})).map_err(|e| e.to_string())
    }

    fn end(&mut self) {
        self.ask(&json!({"kind": "end"}));
        self.search = None;
    }

    /// The window `label` closed, or its page is a new one: what the old one found is gone.
    fn leave(&mut self, label: &str) {
        self.serving.remove(label);
        if let Some(search) = &mut self.search {
            search.asked.remove(label);
        }
    }
}

/// Where the window's top left corner goes on a display (`x, y, width, height`, from its top left).
fn spot((x, y, width, height): (f64, f64, f64, f64), size: (f64, f64), scale: f64) -> (f64, f64) {
    (x + (width - size.0 * scale) / 2.0, y + (height * DOWN - ABOVE * scale).max(0.0))
}

fn window_plan() -> WindowPlan {
    WindowPlan { label: DESKTOP_WINDOW.into(), route: "/desktop".into(), title: "Vertex".into(), size: SIZE, min_size: None, resizable: false, bare: true }
}

/// Builds the window, hidden, off the main thread. Its page shows it when it was summoned meanwhile.
fn prepare<R: Runtime>(app: &AppHandle<R>, after: Duration) {
    let app = app.clone();
    tauri::async_runtime::spawn(async move {
        tokio::time::sleep(after).await;
        let desktop = app.state::<Desktop>();
        let _opening = desktop.opening.lock().await;
        if app.get_webview_window(DESKTOP_WINDOW).is_some() {
            return;
        }
        if let Err(e) = crate::windows::build(&app, &window_plan()) {
            eprintln!("[desktop] could not open the palette: {e}");
            state(&app).wanted = None;
            return;
        }
        if let Some(window) = app.get_webview_window(DESKTOP_WINDOW) {
            #[cfg(target_os = "macos")]
            macos::float(&window);
            #[cfg(not(target_os = "macos"))]
            let _ = window.set_always_on_top(true).and_then(|()| window.set_visible_on_all_workspaces(true));
        }
    });
}

/// On the display the pointer is on.
#[cfg(not(target_os = "macos"))]
fn place<R: Runtime>(app: &AppHandle<R>, window: &WebviewWindow<R>) -> tauri::Result<()> {
    let pointer = app.cursor_position()?;
    let Some(display) = app.monitor_from_point(pointer.x, pointer.y)?.or(app.primary_monitor()?) else { return Ok(()) };
    let (at, size) = (display.position(), display.size());
    let (x, y) = spot((at.x.into(), at.y.into(), size.width.into(), size.height.into()), SIZE, display.scale_factor());
    window.set_position(tauri::PhysicalPosition::new(x, y))
}

fn show<R: Runtime>(app: &AppHandle<R>, query: &str) {
    let Some(window) = app.get_webview_window(DESKTOP_WINDOW) else { return };
    {
        let mut state = state(app);
        state.shown = true;
        state.tell(json!({"kind": "shown", "query": query}));
    }
    #[cfg(target_os = "macos")]
    macos::show(&window);
    #[cfg(not(target_os = "macos"))]
    if let Err(e) = place(app, &window).and_then(|()| window.show()).and_then(|()| {
        // X11's window managers put a window that comes back where it was.
        if cfg!(target_os = "linux") { place(app, &window) } else { Ok(()) }
    }).and_then(|()| window.set_focus()) {
        eprintln!("[desktop] {e}");
    }
}

/// Shows the palette, or hides it when it's there. With a `query` it stays, looking for that.
pub(crate) fn toggle<R: Runtime>(app: &AppHandle<R>, query: Option<String>) {
    let (shown, ready) = {
        let mut state = state(app);
        // X11 takes the keyboard from it for its own keys, before they're heard here: they mustn't bring it back.
        let by_keys = cfg!(target_os = "linux") && state.left.take().is_some_and(|at| at.elapsed() < Duration::from_millis(300));
        let shown = query.is_none() && (state.shown || by_keys || state.wanted.take().is_some());
        let ready = state.page.is_some();
        if !shown && !ready {
            state.wanted = Some(query.clone().unwrap_or_default());
        }
        (shown, ready)
    };
    match (shown, ready) {
        (true, _) => hide(app),
        (false, true) => show(app, query.as_deref().unwrap_or_default()),
        (false, false) => prepare(app, Duration::ZERO),
    }
}

/// Something else got the keyboard.
pub(crate) fn left<R: Runtime>(app: &AppHandle<R>) {
    {
        let mut state = state(app);
        state.left = state.shown.then(Instant::now);
    }
    hide(app);
}

/// Hides the palette and ends its search. The app that was in front never left it, so it has the keyboard again.
pub(crate) fn hide<R: Runtime>(app: &AppHandle<R>) {
    {
        let mut state = state(app);
        if !std::mem::take(&mut state.shown) {
            return;
        }
        state.end();
        state.tell(json!({"kind": "hidden"}));
    }
    if let Some(window) = app.get_webview_window(DESKTOP_WINDOW) {
        let _ = window.hide();
    }
}

/// What the palette may know of a session: not what's open in it.
#[derive(Debug, PartialEq, Serialize)]
pub struct Place {
    uuid: String,
    path: String,
    /// A single file's window.
    file: bool,
    open: bool,
}

/// Those open and then the closed ones, the last used first.
fn places(sessions: &[Value]) -> Vec<Place> {
    let mut sessions: Vec<&Value> = sessions.iter().collect();
    sessions.sort_by_key(|s| (s["open"] != json!(true), std::cmp::Reverse(s["lastOpened"].as_u64())));
    sessions.into_iter().filter_map(|s| Some(Place {
        uuid: s["uuid"].as_str()?.to_owned(),
        path: s["rootFileOrFolderAbsolutePath"].as_str().filter(|path| !path.is_empty())?.to_owned(),
        file: s["sessionType"] != json!("workspace"),
        open: s["open"] == json!(true),
    })).collect()
}

/// Something in Vertex was chosen: it comes forward, and the palette goes.
pub(crate) fn enter<R: Runtime>(app: &AppHandle<R>) {
    #[cfg(target_os = "macos")]
    macos::activate(app);
    hide(app);
}

/// A window is gone.
pub(crate) fn destroyed<R: Runtime>(app: &AppHandle<R>, label: &str) {
    let mut state = state(app);
    if label == DESKTOP_WINDOW {
        state.end();
        (state.page, state.wanted, state.shown) = (None, None, false);
    } else {
        state.leave(label);
    }
}

fn wanted_keys(settings: &Value) -> Option<String> {
    let on = settings["plugins"]["enabled"][PLUGIN] != json!(false);
    settings["shortcuts"][COMMAND].as_str().filter(|keys| on && !keys.is_empty()).map(str::to_owned)
}

fn register<R: Runtime>(app: &AppHandle<R>, keys: &str) -> Result<(), String> {
    // The crate says nothing there: it asks X11, which Wayland's own windows never hear from.
    if cfg!(target_os = "linux") && std::env::var_os("WAYLAND_DISPLAY").is_some() {
        return Err("wayland".into());
    }
    let shortcuts = app.try_state::<GlobalShortcut<R>>().ok_or("unavailable")?;
    shortcuts.on_shortcut(keys, |app, _, event| {
        if event.state == ShortcutState::Pressed {
            toggle(app, None);
        }
    }).map_err(|e| e.to_string())
}

/// Has the system's keys follow the settings. On the main thread, where the system wants it and no two run at once.
fn follow<R: Runtime>(app: &AppHandle<R>) {
    let wanted = app.state::<AppState>().read_settings(app, wanted_keys);
    let had = state(app).keys.clone();
    if had.keys == wanted && had.error.is_none() {
        return;
    }
    if let (Some(keys), None) = (&had.keys, &had.error) {
        if let Some(Err(e)) = app.try_state::<GlobalShortcut<R>>().map(|shortcuts| shortcuts.unregister(keys.as_str())) {
            eprintln!("[desktop] {keys}: {e}");
        }
    }
    let error = wanted.as_ref().and_then(|keys| register(app, keys).err());
    let works = wanted.is_some() && error.is_none();
    state(app).keys = Keys { keys: wanted, error };
    if works {
        // There for the first press. At launch the other windows come first.
        prepare(app, Duration::from_secs(1));
    }
}

/// At launch, before any settings change. Without the system's keys the menus still open the palette.
pub(crate) fn start<R: Runtime>(app: &AppHandle<R>) {
    if let Err(e) = app.plugin(tauri_plugin_global_shortcut::Builder::new().build()) {
        eprintln!("[desktop] no keys for every app: {e}");
    }
    let handle = app.clone();
    app.state::<AppState>().on_settings_change(Box::new(move |old, new| {
        if wanted_keys(old) != wanted_keys(new) {
            let app = handle.clone();
            let _ = handle.run_on_main_thread(move || follow(&app));
        }
    }));
    follow(app);
}

/// The palette's page listens; what was asked for before shows now.
#[tauri::command]
pub async fn desktop_page<R: Runtime>(app: AppHandle<R>, messages: Channel<Value>) {
    let wanted = {
        let mut state = state(&app);
        state.end();
        state.page = Some(messages);
        state.wanted.take()
    };
    if let Some(query) = wanted {
        show(&app, &query);
    }
}

#[tauri::command]
pub async fn desktop_places<R: Runtime>(app: AppHandle<R>) -> Result<Vec<Place>, String> {
    app.state::<AppState>().sessions(&app, places)
}

/// A workspace's window answers searches from now on.
#[tauri::command]
pub async fn desktop_serve<R: Runtime>(app: AppHandle<R>, webview: Webview<R>, requests: Channel<Value>) {
    let mut state = state(&app);
    state.leave(webview.label());
    state.serving.insert(webview.label().to_owned(), requests);
}

#[tauri::command]
pub async fn desktop_search<R: Runtime>(app: AppHandle<R>, search: String, query: String, only: Option<String>) -> Result<Vec<String>, String> {
    let query: String = query.chars().take(500).collect();
    let asked = state(&app).begin(&search, &query, only.as_deref())?;
    if !query.is_empty() {
        tauri::async_runtime::spawn(async move {
            tokio::time::sleep(PAUSE).await;
            state(&app).paused(&search);
        });
    }
    Ok(asked)
}

#[tauri::command]
pub async fn desktop_answer<R: Runtime>(app: AppHandle<R>, webview: Webview<R>, search: String, answer: Value) -> Result<(), String> {
    state(&app).answer(webview.label(), &search, answer)
}

/// Brings a result's window forward, which opens it there.
#[tauri::command]
pub async fn desktop_run<R: Runtime>(app: AppHandle<R>, search: String, session: String, row: String) -> Result<(), String> {
    let label = format!("{SESSION_WINDOW_PREFIX}{session}");
    let window = app.get_webview_window(&label).ok_or("that workspace is closed")?;
    // Before the window comes forward: the palette hides as soon as it does, which ends the search.
    state(&app).run(&label, &search, &row)?;
    window.unminimize().and_then(|()| window.show()).and_then(|()| window.set_focus()).map_err(|e| e.to_string())?;
    enter(&app);
    Ok(())
}

/// One of Vertex's own commands, in the start window.
#[tauri::command]
pub async fn desktop_command<R: Runtime>(app: AppHandle<R>, id: String) -> Result<(), String> {
    let ran = crate::windows::run_in_main(&app, &id);
    enter(&app);
    ran
}

#[tauri::command]
pub async fn desktop_toggle<R: Runtime>(app: AppHandle<R>, query: Option<String>) {
    toggle(&app, query);
}

#[tauri::command]
pub async fn desktop_hide<R: Runtime>(app: AppHandle<R>) {
    hide(&app);
}

/// The keys for every app, as the system has them now. Keys it refused are asked for again.
#[tauri::command]
pub async fn desktop_keys<R: Runtime>(app: AppHandle<R>) -> Result<Keys, String> {
    let (done, followed) = tokio::sync::oneshot::channel();
    let handle = app.clone();
    app.run_on_main_thread(move || {
        follow(&handle);
        let _ = done.send(state(&handle).keys.clone());
    }).map_err(|e| e.to_string())?;
    followed.await.map_err(|e| e.to_string())
}

/// A panel takes the keyboard without bringing its app forward, so the app in front stays there, also in full screen.
/// Tauri's window isn't one: it becomes one once it's built.
#[cfg(target_os = "macos")]
mod macos {
    use super::*;
    use objc2::runtime::{AnyClass, AnyObject, Bool, ClassBuilder, Sel};
    use objc2::{class, msg_send, sel};
    use objc2_foundation::{NSPoint, NSRect};
    use std::sync::LazyLock;

    extern "C-unwind" fn yes(_: &AnyObject, _: Sel) -> Bool {
        Bool::YES
    }

    extern "C-unwind" fn nothing(_: &AnyObject, _: Sel, _: *mut AnyObject) {}

    static PANEL: LazyLock<&'static AnyClass> = LazyLock::new(|| {
        let mut panel = ClassBuilder::new(c"VertexPanel", class!(NSPanel)).expect("one VertexPanel class");
        // Where Tauri's window keeps its own state after NSWindow's: it still reads that there.
        panel.add_ivar::<usize>(c"_tauri");
        // SAFETY: the signatures are the overridden methods'. A window without a title bar of its own refuses the
        // keyboard, and a panel takes Escape for a click on its close button: here it's the page's.
        unsafe {
            panel.add_method(sel!(canBecomeKeyWindow), yes as extern "C-unwind" fn(_, _) -> _);
            panel.add_method(sel!(cancelOperation:), nothing as extern "C-unwind" fn(_, _, _));
        }
        panel.register()
    });

    fn on_main<R: Runtime>(window: &WebviewWindow<R>, f: impl FnOnce(&AnyObject) + Send + 'static) {
        let handle = window.clone();
        let _ = window.run_on_main_thread(move || {
            if let Ok(ns_window) = handle.ns_window() {
                // SAFETY: this window's live NSWindow, on the main thread; `handle` keeps it for the call.
                f(unsafe { &*ns_window.cast::<AnyObject>() });
            }
        });
    }

    pub(super) fn float<R: Runtime>(window: &WebviewWindow<R>) {
        on_main(window, |window| {
            if window.class().instance_size() != PANEL.instance_size() {
                // Still the palette, but Vertex comes forward with it.
                eprintln!("[desktop] Tauri's window changed: the palette stays an ordinary one");
                return;
            }
            // SAFETY: both classes are NSWindow's storage and one word, and NSPanel adds none of its own.
            unsafe {
                AnyObject::set_class(window, *PANEL);
                let mask: usize = msg_send![window, styleMask];
                // NSWindowStyleMaskNonactivatingPanel.
                let _: () = msg_send![window, setStyleMask: mask | 1 << 7];
                // NSStatusWindowLevel: over other apps' windows, under the system's own.
                let _: () = msg_send![window, setLevel: 25isize];
                // CanJoinAllSpaces, IgnoresCycle and FullScreenAuxiliary.
                let _: () = msg_send![window, setCollectionBehavior: 1usize | 1 << 6 | 1 << 8];
                let _: () = msg_send![window, setHidesOnDeactivate: false];
                // NSWindowAnimationBehaviorUtilityWindow: the system's fade, both ways.
                let _: () = msg_send![window, setAnimationBehavior: 4isize];
            }
        });
    }

    /// On the display the pointer is on, in AppKit's own coordinates: displays of different scales have no others in common.
    pub(super) fn show<R: Runtime>(window: &WebviewWindow<R>) {
        on_main(window, |window| unsafe {
            let pointer: NSPoint = msg_send![class!(NSEvent), mouseLocation];
            let screens: *mut AnyObject = msg_send![class!(NSScreen), screens];
            let count: usize = msg_send![screens, count];
            let frames = (0..count).map(|i| {
                let screen: *mut AnyObject = msg_send![screens, objectAtIndex: i];
                let frame: NSRect = msg_send![screen, frame];
                frame
            }).collect::<Vec<_>>();
            let under = |f: &&NSRect| (f.origin.x..=f.origin.x + f.size.width).contains(&pointer.x) && (f.origin.y..=f.origin.y + f.size.height).contains(&pointer.y);
            if let Some(screen) = frames.iter().find(under).or(frames.first()) {
                let (x, down) = spot((screen.origin.x, 0.0, screen.size.width, screen.size.height), SIZE, 1.0);
                // AppKit counts up from the bottom.
                let _: () = msg_send![window, setFrameTopLeftPoint: NSPoint::new(x, screen.origin.y + screen.size.height - down)];
            }
            let nobody: *const AnyObject = std::ptr::null();
            let _: () = msg_send![window, makeKeyAndOrderFront: nobody];
        });
    }

    pub(super) fn activate<R: Runtime>(app: &AppHandle<R>) {
        let _ = app.run_on_main_thread(|| unsafe {
            let app: *mut AnyObject = msg_send![class!(NSApplication), sharedApplication];
            let _: () = msg_send![app, activateIgnoringOtherApps: true];
        });
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::{Arc, Mutex};
    use tauri::ipc::InvokeResponseBody;

    type Heard = Arc<Mutex<Vec<Value>>>;

    fn channel() -> (Channel<Value>, Heard) {
        let heard = Heard::default();
        let to = heard.clone();
        let channel = Channel::new(move |body| {
            if let InvokeResponseBody::Json(json) = body {
                to.lock().unwrap().push(serde_json::from_str(&json).unwrap());
            }
            Ok(())
        });
        (channel, heard)
    }

    fn kinds(heard: &Heard) -> Vec<String> {
        heard.lock().unwrap().drain(..).map(|m| m["kind"].as_str().unwrap().to_owned()).collect()
    }

    /// Two workspaces open and the palette shown.
    fn open() -> (State, Heard, Heard, Heard) {
        let ((page, seen), (a, asked_a), (b, asked_b)) = (channel(), channel(), channel());
        let serving = HashMap::from([("session-a".to_owned(), a), ("session-b".to_owned(), b)]);
        (State { page: Some(page), shown: true, serving, ..State::default() }, seen, asked_a, asked_b)
    }

    #[test]
    fn each_open_workspace_answers_for_itself_and_only_the_palette_hears() {
        let (mut state, seen, a, b) = open();
        let mut asked = state.begin("1", "tide", None).unwrap();
        asked.sort();
        assert_eq!(asked, ["a", "b"]);
        assert_eq!((kinds(&a), kinds(&b)), (vec!["search".to_owned()], vec!["search".to_owned()]));
        // What it says about whose it is counts for nothing.
        state.answer("session-a", "1", json!({"rows": [1], "session": "b"})).unwrap();
        let heard = seen.lock().unwrap().clone();
        assert_eq!((&heard[0]["session"], &heard[0]["answer"]["rows"]), (&json!("a"), &json!([1])));
        assert!(kinds(&a).is_empty() && kinds(&b).is_empty());
        assert!(state.answer("session-c", "1", json!({})).is_err());
        assert!(state.answer("session-b", "1", json!({"rows": "x".repeat(ANSWER_MAX)})).is_err());
        state.answer("session-a", "1", json!({})).unwrap();
        assert!(state.answer("session-a", "1", json!({})).is_err(), "a window answered without end");
    }

    #[test]
    fn narrowed_to_one_workspace_the_others_are_not_asked() {
        let (mut state, _, a, b) = open();
        assert_eq!(state.begin("1", "tide", Some("b")).unwrap(), ["b"]);
        state.paused("1");
        assert!(kinds(&a).is_empty());
        assert_eq!(kinds(&b), ["search", "text"]);
        assert!(state.answer("session-a", "1", json!({})).is_err());
        assert!(state.begin("2", "tide", Some("gone")).unwrap().is_empty());
    }

    #[test]
    fn a_row_runs_only_for_the_search_on_screen_in_the_window_that_found_it() {
        let (mut state, _, a, b) = open();
        state.begin("1", "tide", None).unwrap();
        assert!(state.run("session-a", "1", "note").is_err(), "it hasn't answered");
        state.answer("session-a", "1", json!({})).unwrap();
        assert!(state.run("session-b", "1", "note").is_err());
        state.run("session-a", "1", "note").unwrap();
        assert_eq!(a.lock().unwrap().last().unwrap(), &json!({"kind": "run", "search": "1", "row": "note"}));
        // The next search, its late answers and the pause after typing.
        state.begin("2", "tides", None).unwrap();
        assert!(state.run("session-a", "1", "note").is_err());
        assert!(state.answer("session-b", "1", json!({})).is_err());
        kinds(&b);
        state.paused("1");
        assert!(kinds(&b).is_empty());
        // Hidden.
        state.answer("session-a", "2", json!({})).unwrap();
        state.end();
        state.shown = false;
        assert!(state.run("session-a", "2", "note").is_err());
        assert!(state.begin("3", "tide", None).is_err());
    }

    #[test]
    fn a_closed_window_keeps_nothing_for_the_one_opened_in_its_place() {
        let (mut state, _, _, _) = open();
        state.begin("1", "tide", None).unwrap();
        state.answer("session-a", "1", json!({})).unwrap();
        state.leave("session-a");
        let (again, heard) = channel();
        state.serving.insert("session-a".into(), again);
        assert!(state.run("session-a", "1", "note").is_err());
        assert!(state.answer("session-a", "1", json!({})).is_err());
        state.paused("1");
        assert!(kinds(&heard).is_empty(), "the old search was replayed");
    }

    #[test]
    fn the_palette_knows_sessions_by_name_and_lists_the_open_ones_first() {
        let session = |uuid: &str, open: bool, last: u64| json!({"uuid": uuid, "sessionType": "workspace", "rootFileOrFolderAbsolutePath": format!("/{uuid}"), "open": open, "lastOpened": last, "context": {"openedFilePaths": ["private.md"]}});
        let mut note = session("note", true, 2);
        note["sessionType"] = json!("singlespace");
        let found = places(&[session("old", false, 9), session("first", true, 1), note, json!({"uuid": "empty"})]);
        assert_eq!(found.iter().map(|p| (p.uuid.as_str(), p.file, p.open)).collect::<Vec<_>>(), [("note", true, true), ("first", false, true), ("old", false, false)]);
        assert!(!serde_json::to_string(&found).unwrap().contains("private"));
    }

    #[test]
    fn keys_are_the_users_choice_and_go_with_the_plugin() {
        let chosen = |enabled: Value| json!({"plugins": {"enabled": enabled}, "shortcuts": {"palette:desktop": "Alt+Space"}});
        assert_eq!(wanted_keys(&json!({})), None, "no keys unless they're chosen");
        assert_eq!(wanted_keys(&json!({"shortcuts": {"palette:desktop": ""}})), None);
        assert_eq!(wanted_keys(&chosen(json!({}))).as_deref(), Some("Alt+Space"));
        assert_eq!(wanted_keys(&chosen(json!({"palette": false}))), None);
    }

    #[test]
    fn the_palette_is_centered_near_the_top_of_its_display() {
        assert_eq!(spot((0.0, 0.0, 1740.0, 1000.0), SIZE, 1.0), (500.0, 140.0));
        // A display left of and above the first, at twice the scale.
        assert_eq!(spot((-3480.0, -2000.0, 3480.0, 2000.0), SIZE, 2.0), (-2480.0, -1720.0));
        // Too small for the room above it.
        assert_eq!(spot((0.0, 0.0, 740.0, 200.0), SIZE, 1.0), (0.0, 0.0));
    }
}
