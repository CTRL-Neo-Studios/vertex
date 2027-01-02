//! Vertex without a window (UX10), if the user chose that: closing the last window leaves it running, and opening at
//! login starts it there. No page runs meanwhile, so the ways back are Rust's: the Dock's icon and the menu bar on
//! macOS, an icon in the tray elsewhere, and starting Vertex again anywhere.

use crate::state::AppState;
use crate::windows::{show_main, WindowRequest, MAIN_WINDOW};
use auto_launch::{AutoLaunch, AutoLaunchBuilder, WindowsEnableMode};
use serde::Serialize;
use serde_json::Value;
use tauri::menu::{Menu, MenuItem, PredefinedMenuItem};
use tauri::{AppHandle, Manager, Runtime};

/// What the system starts Vertex with at login.
pub const BACKGROUND_FLAG: &str = "--background";
const OPEN: &str = "background:open";
const SETTINGS: &str = "background:settings";
const QUIT: &str = "background:quit";

fn kept(settings: &Value) -> bool {
    settings["keepRunning"] == true
}

/// Whether Vertex stays once its last window is closed.
pub fn keeps_running<R: Runtime>(app: &AppHandle<R>) -> bool {
    app.state::<AppState>().read_settings(app, kept)
}

const LOCALES: [(&str, &str); 2] = [
    ("en", include_str!("../../../../i18n/locales/en.json")),
    ("zh-CN", include_str!("../../../../i18n/locales/zh-CN.json")),
];

/// The app's own texts in the user's language, as `resolveLocale` picks it (`shared/utils/locale.ts`).
fn texts(settings: &Value, system: &str) -> Value {
    let language = settings["language"].as_str().filter(|l| LOCALES.iter().any(|(code, _)| code == l)).unwrap_or(system);
    let family = |code: &str| code.split(['-', '_']).next().map(str::to_lowercase);
    let (_, json) = LOCALES.iter().find(|(code, _)| *code == language).or_else(|| LOCALES.iter().find(|(code, _)| family(code) == family(language))).unwrap_or(&LOCALES[0]);
    serde_json::from_str::<Value>(json).map(|mut all| all["app"].take()).unwrap_or_default()
}

/// Open Vertex, Settings and Quit, and in macOS's menu bar also what gives the palette's field its editing keys.
fn menu<R: Runtime>(app: &AppHandle<R>) -> tauri::Result<Menu<R>> {
    let system = sys_locale::get_locale().unwrap_or_default();
    let texts = app.state::<AppState>().read_settings(app, |settings| texts(settings, &system));
    let item = |id: &str, text: &Value, keys: &str| MenuItem::with_id(app, id, text.as_str().unwrap_or(id), true, cfg!(target_os = "macos").then_some(keys).filter(|keys| !keys.is_empty()));
    let open = item(OPEN, &texts["background"]["open"], "")?;
    let settings = item(SETTINGS, &texts["commands"]["settings"], "CmdOrCtrl+,")?;
    let line = PredefinedMenuItem::separator(app)?;
    let quit = item(QUIT, &texts["commands"]["quit"], "CmdOrCtrl+Q")?;
    #[cfg(not(target_os = "macos"))]
    return Menu::with_items(app, &[&open, &settings, &line, &quit]);
    #[cfg(target_os = "macos")]
    {
        use tauri::menu::Submenu;
        let edit = Submenu::with_items(app, texts["menu"]["edit"].as_str().unwrap_or("Edit"), true, &[
            &PredefinedMenuItem::undo(app, None)?,
            &PredefinedMenuItem::redo(app, None)?,
            &PredefinedMenuItem::separator(app)?,
            &PredefinedMenuItem::cut(app, None)?,
            &PredefinedMenuItem::copy(app, None)?,
            &PredefinedMenuItem::paste(app, None)?,
            &PredefinedMenuItem::select_all(app, None)?,
        ])?;
        Menu::with_items(app, &[&Submenu::with_items(app, "Vertex", true, &[&open, &settings, &line, &quit])?, &edit])
    }
}

/// No window is left, or none opened yet. macOS's menu bar still has the last window's menu, whose page is gone.
pub(crate) fn rest<R: Runtime>(app: &AppHandle<R>) {
    #[cfg(target_os = "macos")]
    if let Err(e) = menu(app).and_then(|menu| app.set_menu(menu)) {
        eprintln!("[background] no menu: {e}");
    }
    #[cfg(not(target_os = "macos"))]
    let _ = app;
}

/// The icon in the tray, there while Vertex would stay: with no Dock nothing else says that it's running.
#[cfg(not(target_os = "macos"))]
fn tray<R: Runtime>(app: &AppHandle<R>) {
    use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
    const TRAY: &str = "vertex";
    app.remove_tray_by_id(TRAY);
    if !keeps_running(app) {
        return;
    }
    let built = menu(app).and_then(|menu| {
        let mut tray = TrayIconBuilder::with_id(TRAY).tooltip("Vertex").menu(&menu).show_menu_on_left_click(false).on_tray_icon_event(|tray, event| {
            if let TrayIconEvent::Click { button: MouseButton::Left, button_state: MouseButtonState::Up, .. } = event {
                show_main(tray.app_handle());
            }
        });
        if let Some(icon) = app.default_window_icon() {
            tray = tray.icon(icon.clone());
        }
        tray.build(app)
    });
    if let Err(e) = built {
        eprintln!("[background] no icon in the tray: {e}");
    }
}

/// At launch, before any window.
pub(crate) fn start<R: Runtime>(app: &AppHandle<R>) {
    app.on_menu_event(|app, event| match event.id().as_ref() {
        OPEN => show_main(app),
        SETTINGS => {
            let app = app.clone();
            tauri::async_runtime::spawn(async move {
                if let Err(e) = crate::windows::open(&app, MAIN_WINDOW, WindowRequest::Settings { path: None, scope: None }).await {
                    eprintln!("[background] {e}");
                }
            });
        }
        QUIT => quit(app),
        _ => {}
    });
    #[cfg(not(target_os = "macos"))]
    {
        let handle = app.clone();
        app.state::<AppState>().on_settings_change(Box::new(move |old, new| {
            if (kept(old), &old["language"]) != (kept(new), &new["language"]) {
                let app = handle.clone();
                let _ = handle.run_on_main_thread(move || tray(&app));
            }
        }));
        tray(app);
    }
}

fn quit<R: Runtime>(app: &AppHandle<R>) {
    let app = app.clone();
    tauri::async_runtime::spawn(async move {
        if crate::quit_app(app.clone(), None).await {
            return;
        }
        // A workspace couldn't save, and says so in its window.
        if let Some((_, window)) = app.webview_windows().into_iter().find(|(label, _)| label.starts_with(crate::api::SESSION_WINDOW_PREFIX)) {
            let _ = window.unminimize().and_then(|()| window.show()).and_then(|()| window.set_focus());
        }
    });
}

/// The Dock's icon was clicked with no window to be seen.
#[cfg(target_os = "macos")]
pub fn reopened<R: Runtime>(app: &AppHandle<R>) {
    match app.webview_windows().into_values().find(|window| window.is_minimized().unwrap_or(false)) {
        Some(window) => {
            let _ = window.unminimize().and_then(|()| window.set_focus());
        }
        None => show_main(app),
    }
}

/// Opening at login, as the system has it now: Vertex keeps no setting that could say otherwise. `problem` is why it
/// can't (`dev`, `moved`, `system`: a text in Settings), or what the system said.
#[derive(Debug, PartialEq, Serialize)]
pub struct Login {
    on: bool,
    problem: Option<String>,
}

/// The system's item for the app at `exe`.
fn item(name: &str, identifier: &str, exe: &str) -> Result<AutoLaunch, String> {
    AutoLaunchBuilder::new()
        // The file's name on macOS, what people read elsewhere.
        .set_app_name(if cfg!(target_os = "macos") { identifier } else { name })
        .set_app_path(exe)
        .set_args(&[BACKGROUND_FLAG])
        .set_bundle_identifiers(&[identifier])
        .set_windows_enable_mode(WindowsEnableMode::CurrentUser)
        .build()
        .map_err(|e| e.to_string())
}

fn executable() -> Result<String, String> {
    if tauri::is_dev() {
        return Err("dev".into());
    }
    let exe = std::env::current_exe().map_err(|e| e.to_string())?;
    // An AppImage runs from a folder that's gone once it quits.
    #[cfg(target_os = "linux")]
    let exe = std::env::var_os("APPIMAGE").map_or(exe, Into::into);
    let exe = exe.into_os_string().into_string().map_err(|exe| format!("{exe:?}"))?;
    // Where macOS runs an app that still is where it was downloaded: another place each time.
    if exe.contains("/AppTranslocation/") {
        return Err("moved".into());
    }
    Ok(exe)
}

fn login<R: Runtime>(app: &AppHandle<R>, turn: Option<bool>) -> Result<Login, String> {
    let exe = executable()?;
    let item = item(&app.package_info().name, &app.config().identifier, &exe)?;
    match turn {
        Some(true) => item.enable(),
        Some(false) => item.disable(),
        None => Ok(()),
    }.map_err(|e| e.to_string())?;
    let on = item.is_enabled().map_err(|e| e.to_string())?;
    #[cfg(target_os = "macos")]
    if on {
        let file = app.path().home_dir().map_err(|e| e.to_string())?.join("Library/LaunchAgents").join(format!("{}.plist", item.get_app_name()));
        if macos::refused(&file) {
            return Err("system".into());
        }
        return Ok(Login { on: macos::starts(&file, &exe), problem: None });
    }
    Ok(Login { on, problem: None })
}

/// Turns opening at login on or off (`null`: neither), and says how it is then.
#[tauri::command]
pub async fn login_item<R: Runtime>(app: AppHandle<R>, turn: Option<bool>) -> Login {
    login(&app, turn).unwrap_or_else(|problem| Login { on: false, problem: Some(problem) })
}

#[cfg(target_os = "macos")]
mod macos {
    use objc2::{msg_send, runtime::AnyClass};
    use objc2_foundation::NSURL;
    use std::path::Path;

    /// Whether the item is for the app at `exe`, not for one that was moved since.
    pub(super) fn starts(file: &Path, exe: &str) -> bool {
        std::fs::read_to_string(file).is_ok_and(|item| item.contains(&format!("<string>{}</string>", exe.replace('&', "&amp;").replace('<', "&lt;").replace('>', "&gt;"))))
    }

    /// Whether it was turned off in System Settings → General → Login Items, which leaves the file. From macOS 13.
    pub(super) fn refused(file: &Path) -> bool {
        const REQUIRES_APPROVAL: isize = 2;
        let (Some(service), Some(url)) = (AnyClass::get(c"SMAppService"), NSURL::from_file_path(file)) else { return false };
        // SAFETY: the class method's own signature, `SMAppServiceStatus` being an NSInteger.
        let status: isize = unsafe { msg_send![service, statusForLegacyURL: &*url] };
        status == REQUIRES_APPROVAL
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn it_stays_only_if_the_user_chose_that() {
        for settings in [Value::Null, json!({}), json!({"keepRunning": "yes"}), json!({"keepRunning": false})] {
            assert!(!kept(&settings), "{settings}");
        }
        assert!(kept(&json!({"keepRunning": true})));
    }

    #[test]
    fn the_menu_speaks_the_apps_language() {
        let open = |settings: Value, system: &str| texts(&settings, system)["background"]["open"].as_str().unwrap().to_owned();
        let (english, chinese) = (open(json!({"language": "en"}), "zh-Hans-CN"), open(json!({"language": "zh-CN"}), "en-US"));
        assert_ne!(english, chinese);
        assert_eq!(open(json!({"language": "system"}), "zh-Hans-CN"), chinese);
        assert_eq!(open(Value::Null, "de-DE"), english);
        for (code, _) in LOCALES {
            let texts = texts(&json!({"language": code}), "");
            for text in [&texts["background"]["open"], &texts["commands"]["settings"], &texts["commands"]["quit"], &texts["menu"]["edit"]] {
                assert!(text.as_str().is_some_and(|t| !t.is_empty()), "a text is missing in {code}");
            }
        }
    }

    #[cfg(target_os = "macos")]
    #[test]
    fn an_item_for_an_app_that_was_moved_isnt_this_ones() {
        let file = std::env::temp_dir().join(format!("{}.plist", uuid::Uuid::new_v4()));
        std::fs::write(&file, "<string>/Applications/A &amp; B.app/Contents/MacOS/Vertex</string>").unwrap();
        assert!(macos::starts(&file, "/Applications/A & B.app/Contents/MacOS/Vertex"));
        assert!(!macos::starts(&file, "/Applications/Vertex.app/Contents/MacOS/Vertex"));
        assert!(!macos::refused(&file), "a file the system doesn't know isn't refused");
        std::fs::remove_file(&file).unwrap();
    }
}
