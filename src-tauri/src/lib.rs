//! The app: builds the plugins (the kernel `tauri-plugin-vertex`, the feature plugins, third-party ones), opens the
//! windows at launch, and hands files the OS asks it to open to the kernel. Every command lives in a plugin, and the
//! kernel makes every window (`windows.rs` there) and decides what it may call (`grants.rs`).

use tauri_plugin_vertex::api;
use url::Url;

/// Every plugin's manifest: the built-ins' list and each `layers/*/plugin.json`, embedded by `build.rs`.
const PLUGINS: &[&str] = include!(concat!(env!("OUT_DIR"), "/plugins.rs"));

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    // Before any thread: it changes the environment.
    let at_login = parse_launch_args(std::env::args_os()).background && first_start();
    // The kernel first: the feature plugins use its API when they're set up.
    let mut builder = tauri::Builder::default()
        .plugin(tauri_plugin_updater::Builder::new().build())
        .plugin(tauri_plugin_vertex::init())
        .plugin(tauri_plugin_vertex_ai::init())
        .plugin(tauri_plugin_vertex_chats::init())
        .plugin(tauri_plugin_vertex_git::init())
        .plugin(tauri_plugin_vertex_media::init())
        .plugin(tauri_plugin_notification::init());

    #[cfg(desktop)]
    {
        builder = builder.plugin(tauri_plugin_single_instance::init(|app, args, _cwd| {
            // Second launch (Windows/Linux file association, or user re-opening the app).
            let launch = parse_launch_args(args);
            if launch.safe_theme {
                if let Err(error) = api::use_stock_theme(app.clone()) {
                    eprintln!("[theme] could not notify windows: {error}");
                }
            }
            match launch.path {
                Some(path) => api::push_open_request(app, path),
                // The login item, with Vertex here already.
                None if launch.background => {}
                None => api::show_main(app),
            }
        }));
        // Each session window (`session-{uuid}`, stable per session) and Settings reopen at their last size and
        // place, pulled back on screen when that monitor is gone. `main`, the start window, stays centred, and the
        // palette comes where the pointer is.
        // The window plan owns the frame. Older Windows sessions saved decorated=false after Decorum ran.
        use tauri_plugin_window_state::{Builder, StateFlags};
        builder = builder.plugin(Builder::new()
            .with_state_flags(StateFlags::all() - StateFlags::DECORATIONS - StateFlags::VISIBLE)
            .with_denylist(&[api::MAIN_WINDOW, api::DESKTOP_WINDOW])
            .build());
        builder = builder.plugin(tauri_plugin_drag::init());
    }

    // Only the macOS traffic-light positioner. On Windows and Linux the page draws the window's buttons (`WindowFrame.vue`).
    #[cfg(target_os = "macos")]
    let builder = builder.plugin(tauri_plugin_decorum::init());

    builder
        .plugin(tauri_plugin_process::init())
        .plugin(tauri_plugin_os::init())
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_clipboard_manager::init())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_fs::init())
        .setup(move |app| {
            let launch = parse_launch_args(std::env::args_os());
            if launch.safe_theme {
                api::use_stock_theme(app.handle().clone())?;
            }
            api::set_plugins(app.handle(), PLUGINS)?;
            api::open_launch_windows(app.handle(), at_login)?;

            // trust.json exists from launch (and old settings migrate then), not only once a window reads it.
            if let Err(e) = api::ensure_trust(app.handle()) {
                eprintln!("[state] could not create trust.json: {e}");
            }

            // Cold start with a file argument (Windows/Linux).
            #[cfg(any(windows, target_os = "linux"))]
            if let Some(path) = launch.path {
                api::push_open_request(app.handle(), path);
            }

            if cfg!(debug_assertions) {
                app.handle().plugin(
                    tauri_plugin_log::Builder::default()
                        .level(log::LevelFilter::Info)
                        .build(),
                )?;
            }
            Ok(())
        })
        .build(context())
        .expect("error while building tauri application")
        .run(|app, event| match event {
            // Not asked for by anyone: the last window closed.
            tauri::RunEvent::ExitRequested { code: None, api: exit, .. } if api::keeps_running(app) => exit.prevent_exit(),
            // Quitting by any route (menu, Dock, ⌘Q, shutdown): windows destroyed from now on stay `open`, for recovery.
            tauri::RunEvent::ExitRequested { .. } => api::set_quitting(app),
            // macOS delivers file associations (cold and warm) as RunEvent::Opened, possibly several at once.
            #[cfg(target_os = "macos")]
            tauri::RunEvent::Opened { urls } => {
                for path in urls.iter().filter_map(|u| u.to_file_path().ok()) {
                    api::push_open_request(app, path.to_string_lossy().into_owned());
                }
            }
            #[cfg(target_os = "macos")]
            tauri::RunEvent::Reopen { has_visible_windows: false, .. } => api::reopened(app),
            _ => {}
        });
}

/// The app's config, assets and ACL. One call site: on macOS it embeds `Info.plist` as a symbol, which can't be
/// defined twice (the test reads the ACL from here too).
fn context() -> tauri::Context<tauri::Wry> {
    tauri::generate_context!()
}

/// Whether this process wasn't started by Vertex itself: a reload or an update starts it with the same arguments, and
/// then its windows are wanted.
fn first_start() -> bool {
    const STARTED: &str = "VERTEX_STARTED";
    let first = std::env::var_os(STARTED).is_none();
    std::env::set_var(STARTED, "1");
    first
}

#[derive(Debug, Default, PartialEq)]
struct Launch {
    safe_theme: bool,
    /// By the system, at login.
    background: bool,
    path: Option<String>,
}

/// Recognize flags only as whole arguments, never inside a path or after `--`.
fn parse_launch_args(args: impl IntoIterator<Item = impl AsRef<std::ffi::OsStr>>) -> Launch {
    let mut flags = true;
    let mut launch = Launch::default();
    for arg in args.into_iter().skip(1) {
        let arg = arg.as_ref().to_string_lossy();
        if flags && arg.starts_with('-') {
            if arg == "--" {
                flags = false;
            } else if arg == "--safe-theme" {
                launch.safe_theme = true;
            } else if arg == api::BACKGROUND_FLAG {
                launch.background = true;
            }
        } else if launch.path.is_none() {
            launch.path = Some(Url::parse(&arg).ok()
                .and_then(|url| url.to_file_path().ok())
                .map(|p| p.to_string_lossy().into_owned())
                .unwrap_or_else(|| arg.into_owned()));
        }
    }
    launch
}

#[cfg(test)]
mod tests {
    use serde_json::{json, Value};
    use tauri::ipc::Origin;
    use tauri_plugin_vertex::api::{self, PluginManifest, WindowKind};

    const CRATES: &[(&str, api::Grants)] = &[
        (tauri_plugin_vertex_ai::PLUGIN, tauri_plugin_vertex_ai::GRANTS),
        (tauri_plugin_vertex_chats::PLUGIN, tauri_plugin_vertex_chats::GRANTS),
        (tauri_plugin_vertex_git::PLUGIN, tauri_plugin_vertex_git::GRANTS),
        (tauri_plugin_vertex_media::PLUGIN, tauri_plugin_vertex_media::GRANTS),
    ];

    /// The app's real ACL with a window of each kind granted as the kernel does it, for the plugins `catalog` and the
    /// global settings `global`. Tauri panics on an identifier it doesn't know, as it would opening the window.
    struct Granted(tauri::Context<tauri::Wry>);

    impl Granted {
        fn new(catalog: &[PluginManifest], global: Value) -> Self {
            let mut context = super::context();
            for (label, kind) in [
                ("main", WindowKind::Main),
                ("session-a", WindowKind::Session),
                ("settings", WindowKind::Settings),
                ("about", WindowKind::About),
                ("plugin:tasks:list:a", WindowKind::Plugin),
                ("desktop", WindowKind::Desktop),
            ] {
                let on = api::plugins_on(kind, catalog, &global, None);
                let root = (kind == WindowKind::Session).then(|| api::Entry { path: std::env::temp_dir(), recursive: true });
                for capability in api::capabilities(label, kind, true, root.as_ref(), on.iter().map(String::as_str), catalog, CRATES).unwrap() {
                    context.runtime_authority_mut().add_capability(capability).unwrap();
                }
            }
            Self(context)
        }

        fn allows(&mut self, command: &str, label: &str) -> bool {
            self.0.runtime_authority_mut().resolve_access(command, label, label, &Origin::Local).is_some()
        }
    }

    fn manifest(json: Value) -> PluginManifest {
        PluginManifest::parse(&json.to_string()).unwrap()
    }

    /// The app's own plugins: the core layers.
    fn app_plugins() -> Vec<PluginManifest> {
        super::PLUGINS.iter().map(|json| PluginManifest::parse(json).unwrap()).collect()
    }

    #[test]
    fn safe_theme_preserves_files_and_never_matches_a_path() {
        use super::{parse_launch_args, Launch};
        let safe = |path: Option<&str>| Launch { safe_theme: true, path: path.map(Into::into), ..Launch::default() };
        assert_eq!(parse_launch_args(["Vertex", "--safe-theme"]), safe(None));
        assert_eq!(parse_launch_args(["Vertex", "--safe-theme", "a.md"]), safe(Some("a.md")));
        assert_eq!(parse_launch_args(["Vertex", "a.md", "--safe-theme"]), safe(Some("a.md")));
        assert_eq!(parse_launch_args(["Vertex", "--", "--safe-theme"]), Launch { path: Some("--safe-theme".into()), ..Launch::default() });
        let path = std::env::temp_dir().join("--safe-theme");
        let url = url::Url::from_file_path(&path).unwrap();
        assert_eq!(parse_launch_args(["Vertex", url.as_str()]), Launch { path: Some(path.to_string_lossy().into_owned()), ..Launch::default() });
        assert_eq!(parse_launch_args(["Vertex", "--background"]), Launch { background: true, ..Launch::default() });
        assert_eq!(parse_launch_args(["Vertex", "--background.md"]), Launch::default());
    }

    #[test]
    fn each_window_kind_gets_its_grant_and_no_more() {
        let mut acl = Granted::new(&app_plugins(), json!({}));
        for label in ["main", "session-a", "settings", "about", "plugin:tasks:list:a"] {
            assert!(acl.allows("plugin:window|start_dragging", label), "drag denied in {label}");
            assert!(acl.allows("plugin:window|internal_toggle_maximize", label), "zoom denied in {label}");
            assert!(acl.allows("plugin:vertex|theme_recovery", label), "theme status denied in {label}");
            assert_eq!(acl.allows("plugin:vertex|use_stock_theme", label), !label.starts_with("plugin:"), "{label}");
            assert_eq!(acl.allows("plugin:vertex|restore_theme", label), label == "settings", "{label}");
            assert_eq!(acl.allows("plugin:vertex|appearance_update", label), label == "settings", "{label}");
            assert_eq!(acl.allows("plugin:vertex|export_theme", label), label == "settings", "{label}");
            assert_eq!(acl.allows("plugin:vertex|stage_theme", label), label == "settings", "{label}");
        }
        assert!(!acl.allows("plugin:window|start_dragging", "unknown"));
        assert!(!acl.allows("plugin:vertex|theme_recovery", "unknown"));
        assert!(!acl.allows("plugin:vertex|use_stock_theme", "unknown"));
        assert!(!acl.allows("plugin:vertex|restore_theme", "unknown"));
        assert!(acl.allows("plugin:vertex-git|git_status", "session-a"));
        assert!(!acl.allows("plugin:vertex-git|git_status", "settings"));
        assert!(acl.allows("plugin:vertex-git|git_clone", "main"));
        assert!(acl.allows("plugin:vertex-ai|ai_key_set", "settings"));
        assert!(!acl.allows("plugin:vertex-ai|ai_key_set", "session-a"));
        assert!(acl.allows("plugin:vertex|sessions_upsert", "main"));
        assert!(!acl.allows("plugin:vertex|sessions_upsert", "settings"));
        assert!(!acl.allows("plugin:vertex|trash_item", "about"));
        assert!(!acl.allows("plugin:vertex-chats|chat_read", "main"));
        assert!(acl.allows("plugin:fs|watch", "session-a"));
        assert!(acl.allows("plugin:vertex|restart_app", "settings"));
        assert!(!acl.allows("plugin:vertex|restart_app", "session-a"));
        // Only through a plugin's `network` and `secrets`: chat's `network` in the windows it runs in.
        assert!(acl.allows("plugin:vertex|http_fetch", "session-a"));
        assert!(!acl.allows("plugin:vertex|http_fetch", "main"));
        assert!(!acl.allows("plugin:vertex|secret_get", "session-a"));
        // Files: their content only under a session window's root (scoped there), whether one exists from anywhere;
        // dialogs only the kernel's, which grant the pick to one window.
        assert!(!acl.allows("plugin:fs|read_text_file", "main"));
        assert!(!acl.allows("plugin:fs|write_text_file", "settings"));
        assert!(acl.allows("plugin:fs|exists", "main"));
        assert!(!acl.allows("plugin:fs|exists", "about"));
        assert!(!acl.allows("plugin:dialog|open", "session-a"));
        assert!(acl.allows("plugin:dialog|message", "session-a"));
        assert!(acl.allows("plugin:vertex|dialog_save", "main"));
        assert!(!acl.allows("plugin:vertex|dialog_save", "settings"));
        assert!(!acl.allows("plugin:dialog|save", "settings"));
        // The opener's reveal checks no scope: only the kernel's, through the gate.
        assert!(!acl.allows("plugin:opener|reveal_item_in_dir", "session-a"));
        assert!(acl.allows("plugin:vertex|reveal_paths", "session-a"));
        // The palette over other apps finds through the workspaces' windows: it reaches nothing itself.
        for command in ["fs|read_text_file", "fs|exists", "vertex|sessions_list", "vertex|search_notes", "vertex|settings_set", "vertex|trust_get", "vertex|plugin_read", "vertex|data_get", "vertex|http_fetch", "vertex|desktop_answer"] {
            assert!(!acl.allows(&format!("plugin:{command}"), "desktop"), "{command} in the palette");
        }
        for label in ["main", "session-a", "settings", "about", "plugin:tasks:list:a"] {
            for command in ["desktop_page", "desktop_search", "desktop_run", "desktop_command"] {
                assert!(!acl.allows(&format!("plugin:vertex|{command}"), label), "{command} in {label}");
            }
            assert!(!acl.allows("plugin:global-shortcut|register", label), "{label}");
        }
        // What the system starts at login is the user's to say, in Settings.
        for label in ["main", "session-a", "about", "plugin:tasks:list:a", "desktop"] {
            assert!(!acl.allows("plugin:vertex|login_item", label), "{label}");
        }
        assert!(acl.allows("plugin:vertex|login_item", "settings"));
        assert!(acl.allows("plugin:vertex|desktop_search", "desktop"));
        assert!(acl.allows("plugin:vertex|desktop_answer", "session-a"));
        // A label the kernel never makes gets nothing.
        assert!(!acl.allows("plugin:fs|read_text_file", "session"));
        assert!(!acl.allows("plugin:vertex|window_open", "evil"));
    }

    #[test]
    fn a_built_in_turned_off_takes_its_crates_commands_with_it() {
        // `bases-map` also asks for `network`: off too, so what's left is only chat's to take.
        let mut off = Granted::new(&app_plugins(), json!({"plugins": {"enabled": {"git": false, "chat": false, "bases-map": false}}}));
        for (command, label) in [("vertex-git|git_status", "session-a"), ("vertex-git|git_clone", "main"), ("vertex-git|git_tokens", "settings"), ("vertex-chats|chat_read", "session-a")] {
            assert!(!off.allows(&format!("plugin:{command}"), label), "{command} in {label}");
        }
        assert!(!off.allows("plugin:vertex|http_fetch", "session-a"), "chat's network went with it");
        assert!(off.allows("plugin:vertex-ai|ai_request", "session-a"));
    }

    #[test]
    fn switching_service_providers_does_not_transfer_file_grants() {
        let catalog = [
            manifest(json!({"id": "wide", "windows": ["main"], "provides": "reader@1", "permissions": ["files-outside-workspace"]})),
            manifest(json!({"id": "limited", "windows": ["main"], "provides": "reader@1", "permissions": ["network"]})),
            manifest(json!({"id": "consumer", "windows": ["main"], "requires": ["reader@1"]})),
        ];
        // Main has no base file root: any file content grant here must come from the selected plugin.
        let mut wide = Granted::new(&catalog, json!({"plugins":{"enabled":{"limited":false}}}));
        let mut limited = Granted::new(&catalog, json!({"plugins":{"enabled":{"wide":false}}}));
        let mut off = Granted::new(&catalog, json!({"plugins":{"enabled":{"wide":false,"limited":false}}}));
        for command in ["plugin:fs|read_text_file", "plugin:fs|write_text_file"] {
            assert!(wide.allows(command, "main"));
            assert!(!limited.allows(command, "main"));
            assert!(!off.allows(command, "main"));
        }
        assert!(limited.allows("plugin:vertex|http_fetch", "main"));
        assert!(!wide.allows("plugin:vertex|http_fetch", "main"));
        assert!(!off.allows("plugin:vertex|http_fetch", "main"));
    }

    #[test]
    fn a_plugins_permissions_reach_the_windows_it_runs_in() {
        let fetcher = |permissions: Value| [manifest(json!({"id": "fetcher", "windows": ["main"], "permissions": permissions}))];
        let mut without = Granted::new(&fetcher(json!([])), json!({}));
        assert!(!without.allows("plugin:vertex|http_fetch", "main"));
        let mut with = Granted::new(&fetcher(json!(["network", "secrets"])), json!({}));
        assert!(with.allows("plugin:vertex|http_fetch", "main"));
        assert!(with.allows("plugin:vertex|secret_set", "main"));
        assert!(!with.allows("plugin:vertex|http_fetch", "settings"));
    }
}
