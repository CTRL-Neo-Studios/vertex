//! The app's windows (Window Permissions Plan, W1). Only Rust creates them, so a window's label, and with it the
//! capability it gets, is the kernel's to give: a webview can ask for a session it knows, Settings, About, or (from a
//! session window) one of a plugin's own windows its manifest declares, never a label. Also the lifecycle around them:
//! the start window shown only while no session window is, each window's style, each session's `open` mark, and a
//! plugin's windows closing with their session window.

use crate::api::SESSION_WINDOW_PREFIX;
use crate::desktop::DESKTOP_WINDOW;
use crate::grants::OwnWindow;
use crate::state::AppState;
use serde::Deserialize;
use serde_json::{json, Value};
use std::collections::HashMap;
use std::sync::{Mutex, PoisonError};
use tauri::{AppHandle, Emitter, Manager, Runtime, Webview, WebviewUrl, WebviewWindowBuilder};

/// A plugin's own windows are labelled `plugin:{plugin}:{window id}:{session uuid}`: one per id and session window.
pub const PLUGIN_WINDOW_PREFIX: &str = "plugin:";
/// A message or readiness handshake. The kernel names the sender from its label, and tags both directions with
/// the native instance: the label alone is reused across close and reopen.
pub const PLUGIN_WINDOW_MESSAGE: &str = "vertex://plugin-window-message";
/// To a session window, when one of its plugins' windows is gone (`{plugin, id, instance}`).
pub const PLUGIN_WINDOW_CLOSED: &str = "vertex://plugin-window-closed";

#[derive(Default)]
pub(crate) struct PluginWindows {
    // Serialize discovery + creation, but never hold the instances lock across a call into the UI thread:
    // Destroyed may run even before build returns.
    opening: tokio::sync::Mutex<()>,
    instances: Mutex<HashMap<String, String>>,
}

impl PluginWindows {
    fn begin(&self, plan: &mut WindowPlan) -> Result<String, String> {
        let mut instances = self.instances.lock().unwrap_or_else(PoisonError::into_inner);
        if instances.contains_key(&plan.label) {
            return Err("plugin window is still closing".into());
        }
        let instance = uuid::Uuid::new_v4().to_string();
        plan.route.push_str("&instance=");
        plan.route.push_str(&instance);
        instances.insert(plan.label.clone(), instance.clone());
        Ok(instance)
    }

    fn current(&self, label: &str) -> Option<String> {
        self.instances.lock().unwrap_or_else(PoisonError::into_inner).get(label).cloned()
    }

    fn matches(&self, label: &str, instance: &str) -> bool {
        self.instances.lock().unwrap_or_else(PoisonError::into_inner).get(label).is_some_and(|current| current == instance)
    }

    fn end(&self, label: &str) -> Option<String> {
        self.instances.lock().unwrap_or_else(PoisonError::into_inner).remove(label)
    }
}

/// To the start window: one of Vertex's own commands to run (`{id}`).
const DESKTOP_RUN_COMMAND: &str = "vertex://desktop-command";

/// A plugin window's label: its plugin, its window id and its session's uuid.
pub fn plugin_window_label(plugin: &str, id: &str, session: &str) -> String {
    format!("{PLUGIN_WINDOW_PREFIX}{plugin}:{id}:{session}")
}

/// What a plugin window's label names: `(plugin, window id, session uuid)`.
pub fn plugin_window_parts(label: &str) -> Option<(&str, &str, &str)> {
    let mut parts = label.strip_prefix(PLUGIN_WINDOW_PREFIX)?.splitn(3, ':');
    Some((parts.next()?, parts.next()?, parts.next().filter(|s| !s.is_empty())?))
}

/// The start window. `tauri.conf.json` describes it (`create: false`); [`open_launch_windows`] builds it.
pub const MAIN_WINDOW: &str = "main";
pub const SETTINGS_WINDOW: &str = "settings";
pub const ABOUT_WINDOW: &str = "about";

/// The window a webview asks for (`window_open`).
#[derive(Debug, Deserialize, PartialEq)]
#[serde(tag = "kind", rename_all = "camelCase")]
pub enum WindowRequest {
    /// A session's window; `title` names its workspace or file.
    Session { uuid: String, title: String },
    /// Settings, on `path` (a page under `/settings`) and `scope` (a workspace root; none for the user's settings).
    Settings { path: Option<String>, scope: Option<String> },
    About,
    /// One of plugin `plugin`'s own windows (its manifest's `ownWindows`), from a session window where it's on, with
    /// `params` (a JSON object) for it to start from.
    Plugin { plugin: String, id: String, params: Option<Value> },
}

/// What a plugin's window is made from: its manifest's declaration and name, and its session's workspace (the window
/// loads that workspace's copy of the plugin when it has one).
#[derive(Debug, Clone, PartialEq)]
pub struct PluginWindowInfo {
    pub window: OwnWindow,
    pub name: String,
    pub root: Option<String>,
}

/// What [`window_open`] builds for a request.
#[derive(Debug, PartialEq)]
pub struct WindowPlan {
    pub label: String,
    /// The app route it loads.
    pub route: String,
    pub title: String,
    pub size: (f64, f64),
    pub min_size: Option<(f64, f64)>,
    pub resizable: bool,
    /// A plugin's `bare` window ([`crate::grants::OwnWindow::bare`]).
    pub bare: bool,
}

/// The longest `params` a plugin's window may start from, as JSON: they travel in its URL.
const PARAMS_MAX: usize = 16 * 1024;

fn encode(s: &str) -> String {
    url::form_urlencoded::byte_serialize(s.as_bytes()).collect()
}

/// The window for `request`, asked for by the window `caller`. `known` says whether a session is in `sessions.json`: a
/// window for any other uuid would still carry a session window's label. `own(caller, plugin, id)` is what a plugin's
/// window is made from, `None` unless that plugin is on in `caller` and declares the id.
pub fn plan(
    request: WindowRequest,
    caller: &str,
    known: impl Fn(&str) -> bool,
    own: impl Fn(&str, &str, &str) -> Option<PluginWindowInfo>,
) -> Result<WindowPlan, String> {
    match request {
        WindowRequest::Session { uuid, title } => {
            if !known(&uuid) {
                return Err(format!("unknown session {uuid:?}"));
            }
            Ok(WindowPlan {
                label: format!("{SESSION_WINDOW_PREFIX}{uuid}"),
                route: "/loading".into(),
                title: format!("Vertex - {title}"),
                size: (900.0, 600.0),
                min_size: None,
                resizable: true,
                bare: false,
            })
        }
        WindowRequest::Settings { path, scope } => {
            let path = path.unwrap_or_else(|| "/settings".into());
            let page = path == "/settings" || path.starts_with("/settings/");
            if !page || path.contains(['?', '#']) || path.split('/').any(|part| part == "..") {
                return Err(format!("not a Settings page: {path:?}"));
            }
            let query = scope.map(|s| format!("?scope={}", url::form_urlencoded::byte_serialize(s.as_bytes()).collect::<String>()));
            Ok(WindowPlan {
                label: SETTINGS_WINDOW.into(),
                route: format!("{path}{}", query.unwrap_or_default()),
                title: "Vertex - Settings".into(),
                size: (900.0, 600.0),
                min_size: None,
                resizable: true,
                bare: false,
            })
        }
        WindowRequest::About => Ok(WindowPlan {
            label: ABOUT_WINDOW.into(),
            route: "/about".into(),
            title: "Vertex".into(),
            size: (420.0, 480.0),
            min_size: None,
            resizable: false,
            bare: false,
        }),
        WindowRequest::Plugin { plugin, id, params } => {
            let session = caller.strip_prefix(SESSION_WINDOW_PREFIX).ok_or("a plugin's window opens from a session window")?;
            let info = own(caller, &plugin, &id).ok_or_else(|| format!("{plugin:?} has no window {id:?} it may open here"))?;
            let params = params.unwrap_or_else(|| json!({}));
            if !params.is_object() {
                return Err("a plugin window's params must be an object".into());
            }
            let params = params.to_string();
            if params.len() > PARAMS_MAX {
                return Err(format!("a plugin window's params are over {PARAMS_MAX} bytes"));
            }
            let root = info.root.map(|r| format!("&root={}", encode(&r))).unwrap_or_default();
            let OwnWindow { width, height, min_width, min_height, resizable, bare, .. } = info.window;
            Ok(WindowPlan {
                label: plugin_window_label(&plugin, &id, session),
                route: format!("/plugin-window/{plugin}/{id}?params={}{root}{}", encode(&params), if bare { "&bare=1" } else { "" }),
                title: info.name,
                size: (width, height),
                min_size: (min_width.is_some() || min_height.is_some()).then(|| (min_width.unwrap_or(0.0), min_height.unwrap_or(0.0))),
                resizable,
                bare,
            })
        }
    }
}

/// Opens the window a webview asks for, or brings it forward (unminimized) when it's open already. `async` on purpose:
/// Tauri runs a synchronous command on the main thread, and building a window there waits on that same thread, so the
/// app froze (seen in W1's first run).
#[tauri::command]
pub async fn window_open<R: Runtime>(app: AppHandle<R>, webview: Webview<R>, request: WindowRequest) -> Result<Option<String>, String> {
    open(&app, webview.label(), request).await
}

pub(crate) async fn open<R: Runtime>(app: &AppHandle<R>, caller: &str, request: WindowRequest) -> Result<Option<String>, String> {
    let mut plan = plan(request, caller, |uuid| app.state::<AppState>().has_session(app, uuid), |caller, plugin, id| crate::grants::own_window(app, caller, plugin, id))?;
    let plugin = plugin_window_parts(&plan.label).is_some();
    let windows = app.state::<PluginWindows>();
    let _opening = if plugin { Some(windows.opening.lock().await) } else { None };
    let chosen = || if caller == DESKTOP_WINDOW { crate::desktop::enter(app) };
    if let Some(window) = app.get_webview_window(&plan.label) {
        window.unminimize().and_then(|()| window.show()).and_then(|()| window.set_focus()).map_err(|e| e.to_string())?;
        chosen();
        let instance = windows.current(&plan.label);
        if let Some(instance) = &instance {
            // An existing child may have announced readiness before any of today's handles existed.
            app.emit_to(plan.label.as_str(), PLUGIN_WINDOW_MESSAGE, json!({"instance": instance, "kind": "probe"})).map_err(|e| e.to_string())?;
        }
        return Ok(instance);
    }
    if !plugin {
        return build(app, &plan).map(|()| {
            chosen();
            None
        });
    }
    let instance = windows.begin(&mut plan)?;
    if let Err(error) = build(app, &plan) {
        windows.end(&plan.label);
        return Err(error);
    }
    // The session's Destroyed event may have enumerated its children before this one was visible.
    if app.get_webview_window(caller).is_none() {
        if let Some(window) = app.get_webview_window(&plan.label) {
            let _ = window.destroy();
        }
    }
    Ok(Some(instance))
}

/// Where a message goes from a session window: one of its plugins' windows.
#[derive(Debug, Deserialize)]
pub struct MessageTarget {
    plugin: String,
    id: String,
}

#[derive(Debug, Deserialize)]
#[serde(tag = "kind", rename_all = "camelCase")]
pub enum WindowFrame {
    Ready,
    Message { message: Value },
    Focus,
    Close,
}

impl WindowFrame {
    /// Name the plugin endpoint from the real caller, never from a supplied session id or sender.
    fn endpoint(&self, caller: &str, to: Option<MessageTarget>) -> Result<String, String> {
        if plugin_window_parts(caller).is_some() {
            if !matches!(self, Self::Ready | Self::Message { .. }) {
                return Err("a plugin window can only send messages or announce readiness".into());
            }
            return Ok(caller.into());
        }
        let session = caller.strip_prefix(SESSION_WINDOW_PREFIX).ok_or("only a session window and its plugins' windows message each other")?;
        let MessageTarget { plugin, id } = to.ok_or("a message from a session window names its plugin's window")?;
        if matches!(self, Self::Ready) || plugin.contains(':') || id.contains(':') {
            return Err("invalid plugin window request".into());
        }
        Ok(plugin_window_label(&plugin, &id, session))
    }
}

/// Bind control operations as well as data to a native instance. A late close must not close a new window by label.
#[tauri::command]
pub async fn window_message<R: Runtime>(app: AppHandle<R>, webview: Webview<R>, to: Option<MessageTarget>, instance: String, frame: WindowFrame) -> Result<(), String> {
    let caller = webview.label();
    let endpoint = frame.endpoint(caller, to)?;
    let window = app.get_webview_window(&endpoint).ok_or("plugin window is closed")?;
    if !app.state::<PluginWindows>().matches(&endpoint, &instance) {
        return Err("plugin window instance is closed".into());
    }
    if let Some((plugin, id, session)) = plugin_window_parts(caller) {
        let target = format!("{SESSION_WINDOW_PREFIX}{session}");
        let mut event = json!({"plugin": plugin, "id": id, "instance": instance});
        if let WindowFrame::Message { message } = frame {
            event["kind"] = json!("message");
            event["message"] = message;
        } else {
            event["kind"] = json!("ready");
        }
        return app.emit_to(target.as_str(), PLUGIN_WINDOW_MESSAGE, event).map_err(|e| e.to_string());
    }
    match frame {
        WindowFrame::Message { message } => app.emit_to(endpoint.as_str(), PLUGIN_WINDOW_MESSAGE, json!({"instance": instance, "kind": "message", "message": message})),
        WindowFrame::Focus => window.unminimize().and_then(|()| window.set_focus()),
        WindowFrame::Close => window.close(),
        WindowFrame::Ready => unreachable!("only plugin windows can announce readiness"),
    }.map_err(|e| e.to_string())
}

/// Builds the window `plan` describes, after granting what it may call.
pub(crate) fn build<R: Runtime>(app: &AppHandle<R>, plan: &WindowPlan) -> Result<(), String> {
    let mut builder = WebviewWindowBuilder::new(app, &plan.label, WebviewUrl::App(plan.route.clone().into()))
        .title(&plan.title)
        // A session reveals itself with its scoped theme and loading page mounted, the palette when it's summoned.
        .visible(!plan.label.starts_with(SESSION_WINDOW_PREFIX) && plan.label != DESKTOP_WINDOW)
        .inner_size(plan.size.0, plan.size.1)
        .resizable(plan.resizable)
        .center()
        // On macOS every window keeps its frame: decorum (the app's title bar plugin) places every window's traffic
        // lights, on opening and on each resize, and dereferences null on a window that has none. A bare window
        // hides them instead (`hide_window_buttons`), its title bar see-through like the rest. Elsewhere the page draws
        // the window's buttons and menu in its own header (`WindowFrame.vue`), and Tauri resizes it by its edges.
        .decorations(cfg!(target_os = "macos"))
        .transparent(true)
        // Tauri's own file-drop handler would take every drop, so the page's HTML5 drag and drop (Files, the
        // editor, chat) would never get one; `tauri.conf.json` says the same for `main`.
        .disable_drag_drop_handler();
    if let Some((width, height)) = plan.min_size {
        builder = builder.min_inner_size(width, height);
    }
    if plan.bare {
        builder = builder.shadow(false).skip_taskbar(true);
    }
    #[cfg(target_os = "macos")]
    {
        builder = builder
            .hidden_title(true)
            .title_bar_style(tauri::TitleBarStyle::Overlay)
            .traffic_light_position(tauri::LogicalPosition::new(14.0, 21.0))
            // A bare window is all the plugin's: its first click is the plugin's too, not only what brings Vertex
            // forward.
            .accept_first_mouse(plan.bare);
    }
    crate::grants::grant_window(app, &plan.label)?;
    let window = builder.build().map_err(|e| e.to_string())?;
    #[cfg(target_os = "macos")]
    if plan.bare {
        hide_window_buttons(&window);
    }
    if let Some(uuid) = window.label().strip_prefix(SESSION_WINDOW_PREFIX) {
        app.state::<AppState>().session_window(app, uuid, true);
        if app.get_webview_window(MAIN_WINDOW).is_none() {
            // Chosen with Vertex in the background: the start window, once it's opened, leaves the others closed.
            app.state::<AppState>().forget_reopen(app);
        }
    }
    Ok(())
}

/// Lets a page draw as often as the screen does (120 times a second on a MacBook Pro's): WebKit holds pages near 60
/// unless this feature, private to it, is off. A WebKit without it keeps its own rate.
#[cfg(target_os = "macos")]
pub(crate) fn draw_every_frame<R: Runtime>(webview: &Webview<R>) {
    let _ = webview.with_webview(|webview| {
        use objc2::{class, msg_send, runtime::AnyObject, sel};
        use objc2_foundation::NSString;
        let cap = NSString::from_str("PreferPageRenderingUpdatesNear60FPSEnabled");
        let class = class!(WKPreferences);
        // SAFETY: on the main thread, with this window's live WKWebView; both private methods are looked for first.
        unsafe {
            let configuration: *mut AnyObject = msg_send![webview.inner().cast::<AnyObject>(), configuration];
            let preferences: *mut AnyObject = msg_send![configuration, preferences];
            let lists: bool = msg_send![class, respondsToSelector: sel!(_features)];
            let sets: bool = msg_send![preferences, respondsToSelector: sel!(_setEnabled:forFeature:)];
            if !lists || !sets {
                return;
            }
            let features: *mut AnyObject = msg_send![class, _features];
            let count: usize = msg_send![features, count];
            for i in 0..count {
                let feature: *mut AnyObject = msg_send![features, objectAtIndex: i];
                let key: *mut AnyObject = msg_send![feature, key];
                let found: bool = msg_send![key, isEqualToString: &*cap];
                if found {
                    let _: () = msg_send![preferences, _setEnabled: false, forFeature: feature];
                }
            }
        }
    });
}

/// Hides a window's close, minimize and zoom buttons (on the main thread, where AppKit wants it).
#[cfg(target_os = "macos")]
fn hide_window_buttons<R: Runtime>(window: &tauri::WebviewWindow<R>) {
    let handle = window.clone();
    let _ = window.run_on_main_thread(move || {
        use objc2::{msg_send, runtime::AnyObject};
        let Ok(ns_window) = handle.ns_window() else { return };
        let ns_window = ns_window.cast::<AnyObject>();
        // NSWindowCloseButton, NSWindowMiniaturizeButton, NSWindowZoomButton.
        for kind in 0usize..3 {
            // SAFETY: `ns_window` is this window's live NSWindow, on the main thread; a missing button is nil.
            unsafe {
                let button: *mut AnyObject = msg_send![ns_window, standardWindowButton: kind];
                if let Some(button) = button.as_ref() {
                    let _: () = msg_send![button, setHidden: true];
                }
            }
        }
    });
}

/// Builds the start window, from its entry in `tauri.conf.json` (`create: false` there, so this is the only way). It
/// shows itself once it's drawn: with a session open only if it was asked for, by a `query` (`show`, or `run` with one
/// of Vertex's own commands).
fn build_main<R: Runtime>(app: &AppHandle<R>, query: &str) -> Result<(), String> {
    let mut config = app.config().app.windows.iter().find(|w| w.label == MAIN_WINDOW).ok_or("no `main` window in tauri.conf.json")?.clone();
    if !query.is_empty() {
        config.url = WebviewUrl::App(format!("/?{query}").into());
    }
    crate::grants::grant_window(app, MAIN_WINDOW)?;
    WebviewWindowBuilder::from_config(app, &config).and_then(|b| b.visible(false).decorations(cfg!(target_os = "macos")).build()).map(|_| ()).map_err(|e| e.to_string())
}

/// The same while Vertex runs. Off the main thread, which building a window waits on.
fn open_main<R: Runtime>(app: &AppHandle<R>, query: String) {
    let app = app.clone();
    tauri::async_runtime::spawn(async move {
        let windows = app.state::<PluginWindows>();
        let _opening = windows.opening.lock().await;
        if app.get_webview_window(MAIN_WINDOW).is_some() {
            if !query.is_empty() {
                show_main(&app);
            }
        } else if let Err(e) = build_main(&app, &query) {
            eprintln!("[windows] no start window: {e}");
        }
    });
}

/// The start window opens what the system asks for: it's there, if only hidden.
pub(crate) fn ensure_main<R: Runtime>(app: &AppHandle<R>) {
    if app.get_webview_window(MAIN_WINDOW).is_none() {
        open_main(app, String::new());
    }
}

/// Runs one of Vertex's own commands in the start window: it knows which those are.
pub(crate) fn run_in_main<R: Runtime>(app: &AppHandle<R>, id: &str) -> Result<(), String> {
    if app.get_webview_window(MAIN_WINDOW).is_some() {
        show_main(app);
        return app.emit_to(MAIN_WINDOW, DESKTOP_RUN_COMMAND, id).map_err(|e| e.to_string());
    }
    // Something else was chosen first: last time's windows stay closed.
    app.state::<AppState>().forget_reopen(app);
    open_main(app, format!("run={}", encode(id)));
    Ok(())
}

/// The windows at launch: the start window, unless the system started Vertex at login to stay in the background, and
/// after `restart_app` every session window that was open, whatever the recovery setting.
pub fn open_launch_windows<R: Runtime>(app: &AppHandle<R>, at_login: bool) -> Result<(), String> {
    if at_login && crate::background::keeps_running(app) {
        crate::background::rest(app);
    } else {
        build_main(app, "")?;
    }
    crate::background::start(app);
    crate::desktop::start(app);
    if crate::state::take_restart(app) {
        for (uuid, root) in app.state::<AppState>().reopenable(app) {
            let title = std::path::Path::new(&root).file_name().map_or(root.clone(), |n| n.to_string_lossy().into_owned());
            if let Err(e) = plan(WindowRequest::Session { uuid, title }, MAIN_WINDOW, |_| true, |_, _, _| None).and_then(|plan| build(app, &plan)) {
                eprintln!("[windows] could not reopen {root} after the restart: {e}");
            }
        }
    }
    Ok(())
}

/// Shows and focuses the start window (a second launch with nothing to open).
pub fn show_main<R: Runtime>(app: &AppHandle<R>) {
    if let Some(main) = app.get_webview_window(MAIN_WINDOW) {
        let _ = main.unminimize();
        let _ = main.show();
        let _ = main.set_focus();
    } else {
        open_main(app, "show".into());
    }
}

/// A window is gone: for a session window, the start window back if it was the last, the session marked closed, and
/// its plugins' windows closed; for a plugin's window, its session window told. The last one gone quits the app, also
/// with the palette's hidden window there, unless it's to keep running.
pub(crate) fn destroyed<R: Runtime>(app: &AppHandle<R>, label: &str) {
    crate::desktop::destroyed(app, label);
    if label == MAIN_WINDOW {
        // It opened last time's windows when it came. The next one isn't a launch.
        app.state::<AppState>().forget_reopen(app);
    } else if let Some(uuid) = label.strip_prefix(SESSION_WINDOW_PREFIX) {
        app.state::<AppState>().session_window(app, uuid, false);
        let last = !app.webview_windows().keys().any(|l| l.starts_with(SESSION_WINDOW_PREFIX) && l != label);
        if last && app.get_webview_window(MAIN_WINDOW).is_some() {
            show_main(app);
        }
        for (other, window) in app.webview_windows() {
            if plugin_window_parts(&other).is_some_and(|(_, _, session)| session == uuid) {
                let _ = window.destroy();
            }
        }
    } else if let Some((plugin, id, session)) = plugin_window_parts(label) {
        if let Some(instance) = app.state::<PluginWindows>().end(label) {
            let _ = app.emit_to(format!("{SESSION_WINDOW_PREFIX}{session}").as_str(), PLUGIN_WINDOW_CLOSED, json!({"plugin": plugin, "id": id, "instance": instance}));
        }
    }
    let windows = app.webview_windows();
    if windows.keys().all(|l| l == label || l == DESKTOP_WINDOW) {
        if crate::background::keeps_running(app) {
            crate::background::rest(app);
        } else if windows.contains_key(DESKTOP_WINDOW) {
            // Not by destroying that one: AppKit can't take down a window that became a panel.
            app.exit(0);
        }
    }
}

/// Keep Home available while a new window is still booting, including when startup fails.
pub(crate) fn session_focused<R: Runtime>(app: &AppHandle<R>) {
    if let Some(main) = app.get_webview_window(MAIN_WINDOW) {
        let _ = main.hide();
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn settings(path: Option<&str>, scope: Option<&str>) -> Result<WindowPlan, String> {
        plan(WindowRequest::Settings { path: path.map(Into::into), scope: scope.map(Into::into) }, MAIN_WINDOW, |_| false, |_, _, _| None)
    }

    #[test]
    fn a_session_window_needs_a_known_session() {
        let request = || WindowRequest::Session { uuid: "abc".into(), title: "Notes".into() };
        let opened = plan(request(), MAIN_WINDOW, |uuid| uuid == "abc", |_, _, _| None).unwrap();
        assert_eq!((opened.label.as_str(), opened.route.as_str(), opened.title.as_str()), ("session-abc", "/loading", "Vertex - Notes"));
        assert!(plan(request(), MAIN_WINDOW, |_| false, |_, _, _| None).is_err());
    }

    #[test]
    fn a_plugin_window_is_one_its_plugin_declares_and_a_session_window_asks_for() {
        let window = OwnWindow { id: "list".into(), width: 360.0, height: 560.0, min_width: Some(280.0), min_height: None, resizable: true, bare: false };
        // What `grants::own_window` answers: tasks is on in session-abc, with one window, `list`.
        let own = |caller: &str, plugin: &str, id: &str| {
            (caller == "session-abc" && plugin == "tasks" && id == "list")
                .then(|| PluginWindowInfo { window: window.clone(), name: "Tasks".into(), root: Some("/Users/me/My Notes".into()) })
        };
        let request = |plugin: &str, id: &str, params: Option<Value>| WindowRequest::Plugin { plugin: plugin.into(), id: id.into(), params };
        let opened = plan(request("tasks", "list", Some(json!({"a": 1}))), "session-abc", |_| true, own).unwrap();
        assert_eq!(opened.label, "plugin:tasks:list:abc");
        assert_eq!(opened.route, "/plugin-window/tasks/list?params=%7B%22a%22%3A1%7D&root=%2FUsers%2Fme%2FMy+Notes");
        assert_eq!((opened.title.as_str(), opened.size, opened.min_size, opened.bare), ("Tasks", (360.0, 560.0), Some((280.0, 0.0)), false));
        assert_eq!(plugin_window_parts(&opened.label), Some(("tasks", "list", "abc")));
        assert_eq!(crate::grants::WindowKind::of(&opened.label), Some(crate::grants::WindowKind::Plugin));

        // An id the manifest lacks, a plugin that's off or not there (both `None` from `own`), a caller that isn't a
        // session window, params that aren't an object or are too long.
        assert!(plan(request("tasks", "board", None), "session-abc", |_| true, own).is_err());
        assert!(plan(request("other", "list", None), "session-abc", |_| true, own).is_err());
        for caller in ["plugin:tasks:list:abc", "settings", MAIN_WINDOW] {
            assert!(plan(request("tasks", "list", None), caller, |_| true, own).is_err(), "{caller}");
        }
        assert!(plan(request("tasks", "list", Some(json!([1]))), "session-abc", |_| true, own).is_err());
        assert!(plan(request("tasks", "list", Some(json!({"x": "y".repeat(PARAMS_MAX)}))), "session-abc", |_| true, own).is_err());
    }

    #[test]
    fn a_bare_window_says_so_to_its_page() {
        let window = OwnWindow { id: "desk".into(), width: 160.0, height: 160.0, min_width: None, min_height: None, resizable: false, bare: true };
        let own = |_: &str, _: &str, _: &str| Some(PluginWindowInfo { window: window.clone(), name: "Furball".into(), root: None });
        let opened = plan(WindowRequest::Plugin { plugin: "furball".into(), id: "desk".into(), params: None }, "session-abc", |_| true, own).unwrap();
        assert!(opened.bare);
        assert_eq!(opened.route, "/plugin-window/furball/desk?params=%7B%7D&bare=1");
    }

    #[test]
    fn a_reopened_label_has_a_fresh_instance_even_after_startup_failure() {
        let windows = PluginWindows::default();
        let make_plan = || {
            let window = OwnWindow { id: "list".into(), width: 360.0, height: 560.0, min_width: None, min_height: None, resizable: true, bare: false };
            plan(WindowRequest::Plugin { plugin: "tasks".into(), id: "list".into(), params: None }, "session-abc", |_| true,
                |_, _, _| Some(PluginWindowInfo { window: window.clone(), name: "Tasks".into(), root: None })).unwrap()
        };
        let mut first = make_plan();
        let old = windows.begin(&mut first).unwrap();
        assert!(first.route.ends_with(&format!("&instance={old}")));
        assert_eq!(windows.current(&first.label), Some(old.clone()));
        assert!(windows.begin(&mut make_plan()).is_err());
        assert_eq!(windows.end(&first.label), Some(old.clone()));
        let new = windows.begin(&mut make_plan()).unwrap();
        assert!(!windows.matches(&first.label, &old));
        assert!(windows.matches(&first.label, &new));
    }

    #[test]
    fn only_the_real_child_can_announce_readiness_and_only_its_session_can_control_it() {
        let child = "plugin:tasks:list:abc";
        let target = || Some(MessageTarget { plugin: "notes".into(), id: "desk".into() });
        assert_eq!(WindowFrame::Ready.endpoint(child, target()).unwrap(), child);
        assert!(WindowFrame::Ready.endpoint("session-abc", target()).is_err());
        assert!(WindowFrame::Close.endpoint(child, target()).is_err());
        assert!(WindowFrame::Focus.endpoint("settings", target()).is_err());
        assert_eq!(WindowFrame::Close.endpoint("session-xyz", target()).unwrap(), "plugin:notes:desk:xyz");
        let injected = Some(MessageTarget { plugin: "notes:desk".into(), id: "other".into() });
        assert!(WindowFrame::Close.endpoint("session-xyz", injected).is_err());
        assert!(serde_json::from_value::<WindowFrame>(json!({"kind": "message"})).is_err());
    }

    #[test]
    fn settings_opens_only_on_its_own_pages() {
        assert_eq!(settings(None, None).unwrap().route, "/settings");
        assert_eq!(settings(Some("/settings/ai/providers"), Some("/Users/me/My Notes")).unwrap().route, "/settings/ai/providers?scope=%2FUsers%2Fme%2FMy+Notes");
        for bad in ["/sessions/x", "/settingsX", "/settings/../sessions", "/settings?x=1", "/settings#y", "settings"] {
            assert!(settings(Some(bad), None).is_err(), "{bad}");
        }
    }

    #[test]
    fn requests_read_their_kind() {
        let about: WindowRequest = serde_json::from_str(r#"{"kind":"about"}"#).unwrap();
        assert_eq!(about, WindowRequest::About);
        let session: WindowRequest = serde_json::from_str(r#"{"kind":"session","uuid":"u","title":"t"}"#).unwrap();
        assert_eq!(session, WindowRequest::Session { uuid: "u".into(), title: "t".into() });
        assert!(serde_json::from_str::<WindowRequest>(r#"{"kind":"main"}"#).is_err());
    }
}
