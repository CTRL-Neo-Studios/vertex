//! What each window may call (Window Permissions Plan, W2 and W3). There's no capability file: before the kernel builds
//! a window it adds that window's grants, its kind's base ([`SHARED`], [`SCOPED`], the kernel's commands) and one per
//! plugin on for it: what its manifest's `permissions` stand for (the permission table, `shared/plugin/permissions.json`)
//! and its crate's commands ([`crate::api::grant`]). A plugin turned on later is granted to the open windows at once
//! ([`regrant`]). Tauri can't take a grant back: a label keeps its grants after its window closes, and a plugin turned
//! off keeps its grants until the app restarts ([`plugins_waiting_restart`]).

use crate::api::SESSION_WINDOW_PREFIX;
use crate::desktop::DESKTOP_WINDOW;
use crate::reach::Entry;
use crate::state::AppState;
use crate::windows::{plugin_window_parts, PluginWindowInfo, ABOUT_WINDOW, MAIN_WINDOW, SETTINGS_WINDOW};
use serde::Deserialize;
use serde_json::Value;
use std::collections::{BTreeMap, BTreeSet, HashMap};
use std::sync::atomic::{AtomicUsize, Ordering};
use std::sync::{LazyLock, Mutex, PoisonError};
use tauri::ipc::CapabilityBuilder;
use tauri::scope::fs::Pattern;
use tauri::{AppHandle, Manager, Runtime};

/// The kinds of window, each with its own grant.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum WindowKind {
    Main,
    Session,
    Settings,
    About,
    /// One of a plugin's own windows (`ownWindows`): only that plugin runs there, and it reaches no workspace. Not a
    /// kind a manifest's `windows` can name.
    #[serde(skip_deserializing)]
    Plugin,
    /// The palette over other apps (`desktop.rs`): no plugin runs there, and it reaches no file.
    #[serde(skip_deserializing)]
    Desktop,
}

impl WindowKind {
    /// The kind of the window `label`; `None` for a label the kernel doesn't make.
    pub fn of(label: &str) -> Option<Self> {
        match label {
            MAIN_WINDOW => Some(Self::Main),
            SETTINGS_WINDOW => Some(Self::Settings),
            ABOUT_WINDOW => Some(Self::About),
            DESKTOP_WINDOW => Some(Self::Desktop),
            _ if label.starts_with(SESSION_WINDOW_PREFIX) => Some(Self::Session),
            _ if plugin_window_parts(label).is_some() => Some(Self::Plugin),
            _ => None,
        }
    }
}

/// Tauri permission identifiers, per window kind: a crate's commands each kind may call.
pub type Grants = &'static [(WindowKind, &'static [&'static str])];

/// What the kernel reads of a plugin's `plugin.json` (validated when it's built or installed).
#[derive(Clone, Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PluginManifest {
    pub id: String,
    #[serde(default)]
    pub name: String,
    #[serde(default = "session_only")]
    pub windows: Vec<WindowKind>,
    #[serde(default)]
    pub permissions: Vec<String>,
    #[serde(default = "on")]
    pub enabled_by_default: bool,
    /// The windows of its own it may open, from a session window where it's on.
    #[serde(default)]
    pub own_windows: Vec<OwnWindow>,
}

/// One of a plugin's own windows, as its manifest declares it: its id and its size (logical pixels).
#[derive(Clone, Debug, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct OwnWindow {
    pub id: String,
    pub width: f64,
    pub height: f64,
    #[serde(default)]
    pub min_width: Option<f64>,
    #[serde(default)]
    pub min_height: Option<f64>,
    #[serde(default = "on")]
    pub resizable: bool,
    /// No frame, title bar or shadow, see-through, and not in the taskbar or the Dock's window list: the plugin draws
    /// all of it.
    #[serde(default)]
    pub bare: bool,
}

fn session_only() -> Vec<WindowKind> {
    vec![WindowKind::Session]
}

fn on() -> bool {
    true
}

impl PluginManifest {
    pub fn parse(json: &str) -> Result<Self, String> {
        serde_json::from_str(json).map_err(|e| format!("a plugin.json: {e}"))
    }
}

/// A manifest's permission names → Tauri permissions. `files-outside-workspace` adds scoped file grants below.
static PERMISSION_TABLE: LazyLock<BTreeMap<String, Vec<String>>> = LazyLock::new(|| {
    serde_json::from_str(include_str!("../../../../shared/plugin/permissions.json")).expect("shared/plugin/permissions.json")
});

/// Every window, whatever its kind: Tauri's own and the third-party plugins' (which the app crate registers).
const SHARED: &[&str] = &[
    "core:default",
    "core:window:default",
    "core:window:allow-center",
    "core:window:allow-close",
    "core:window:allow-destroy",
    "core:window:allow-hide",
    "core:window:allow-maximize",
    "core:window:allow-minimize",
    "core:window:allow-request-user-attention",
    "core:window:allow-set-always-on-bottom",
    "core:window:allow-set-always-on-top",
    "core:window:allow-set-background-color",
    "core:window:allow-set-badge-count",
    "core:window:allow-set-badge-label",
    "core:window:allow-set-closable",
    "core:window:allow-set-content-protected",
    "core:window:allow-set-cursor-grab",
    "core:window:allow-set-cursor-icon",
    "core:window:allow-set-cursor-position",
    "core:window:allow-set-cursor-visible",
    "core:window:allow-set-decorations",
    "core:window:allow-set-effects",
    "core:window:allow-set-enabled",
    "core:window:allow-set-focus",
    "core:window:allow-set-focusable",
    "core:window:allow-set-fullscreen",
    "core:window:allow-set-icon",
    "core:window:allow-set-ignore-cursor-events",
    "core:window:allow-set-max-size",
    "core:window:allow-set-maximizable",
    "core:window:allow-set-min-size",
    "core:window:allow-set-minimizable",
    "core:window:allow-set-overlay-icon",
    "core:window:allow-set-position",
    "core:window:allow-set-progress-bar",
    "core:window:allow-set-resizable",
    "core:window:allow-set-shadow",
    "core:window:allow-set-simple-fullscreen",
    "core:window:allow-set-size",
    "core:window:allow-set-size-constraints",
    "core:window:allow-set-skip-taskbar",
    "core:window:allow-set-theme",
    "core:window:allow-set-title",
    "core:window:allow-set-title-bar-style",
    "core:window:allow-set-visible-on-all-workspaces",
    "core:window:allow-show",
    "core:window:allow-start-dragging",
    "core:window:allow-start-resize-dragging",
    "core:window:allow-toggle-maximize",
    "core:window:allow-unmaximize",
    "core:window:allow-unminimize",
    "core:webview:default",
    "core:webview:allow-clear-all-browsing-data",
    "core:webview:allow-print",
    "core:webview:allow-reparent",
    "core:webview:allow-set-webview-auto-resize",
    "core:webview:allow-set-webview-background-color",
    "core:webview:allow-set-webview-focus",
    "core:webview:allow-set-webview-position",
    "core:webview:allow-set-webview-size",
    "core:webview:allow-set-webview-zoom",
    "core:webview:allow-webview-close",
    "core:webview:allow-webview-hide",
    "core:webview:allow-webview-show",
    // `ask` too (it's the `message` command); Open and Save are the kernel's (`dialogs.rs`), whose picks join one
    // window's reach only.
    "dialog:allow-message",
    "clipboard-manager:allow-write-text",
    "clipboard-manager:allow-write-image",
    "clipboard-manager:allow-read-text",
    "clipboard-manager:allow-read-image",
    // Not `opener:default`: its `allow-reveal-item-in-dir` would be unscoped. Paths are the session windows' (below).
    "opener:allow-open-url",
    "opener:allow-default-urls",
    "os:default",
    "process:default",
    // Not `notification:default`: Vertex sends none, so it's the `notifications` permission's (`permissions.json`).
    "updater:default",
    "drag:default",
    // `fs:default`'s denies only (the webview's own data on Linux and Windows): its allows are global scopes, which
    // Tauri merges across every window.
    "fs:deny-webview-data-linux",
    "fs:deny-webview-data-windows",
];

/// Under a folder, as glob tails: reads with the app's own dot folders and writes (`**` doesn't match a dot path, as
/// Tauri wants a literal leading dot on Unix).
const READ: &[&str] = &["**", "**/.trash", "**/.trash/**", "**/.vertex/types.json", "**/.obsidian/types.json"];
const WRITE: &[&str] = &["**", "**/.vertex", "**/.vertex/**", "**/.trash", "**/.trash/**"];

/// Every window but About may see whether any path exists, its size and dates (recents, recovery, the open, new and
/// clone flows): never its content.
const METADATA: &[&str] = &["fs:allow-exists", "fs:allow-stat"];

/// `tail`'s `/`s as the platform's separator, after `prefix` (an escaped path, or `""` for anywhere).
fn under(prefix: &str, tail: &str) -> String {
    let tail = tail.replace('/', std::path::MAIN_SEPARATOR_STR);
    if prefix.is_empty() {
        tail
    } else {
        format!("{prefix}{}{tail}", std::path::MAIN_SEPARATOR)
    }
}

/// The file and opener permissions under `root` (an escaped path, `""` for anywhere), recursive with the dot folders or
/// only what's directly in it. Never a global `fs:scope`: Tauri merges those across every window.
fn file_scopes(root: &str, recursive: bool) -> Vec<(&'static str, Vec<String>)> {
    let (read, write) = if recursive { (READ, WRITE) } else { (&["*"][..], &["*"][..]) };
    let mut read: Vec<String> = read.iter().map(|t| under(root, t)).collect();
    let write: Vec<String> = write.iter().map(|t| under(root, t)).collect();
    if !root.is_empty() {
        // The folder itself: listing and watching it.
        read.push(root.to_owned());
    }
    vec![
        ("fs:read-all", read.clone()),
        ("fs:write-all", write.clone()),
        // The dot folders' existence (`read-all`'s `exists` covers the rest).
        ("fs:allow-exists", write),
        // Reveal in Finder is the kernel's `reveal_paths`: the opener's command checks no scope.
        ("opener:allow-open-path", read),
    ]
}

fn scoped(capability: CapabilityBuilder, permission: &str, paths: &[String]) -> CapabilityBuilder {
    let allow = paths.iter().map(|path| serde_json::json!({ "path": path })).collect();
    capability.permission_scoped(permission, allow, Vec::new())
}

/// The kernel's own commands, per kind: what the kernel and the built-ins call in each. A plugin gets `http_fetch` and
/// the secret commands through its `network` and `secrets`.
const KERNEL: Grants = &[
    (
        WindowKind::Main,
        &[
            "vertex:allow-window-open",
            "vertex:allow-dialog-open",
            "vertex:allow-dialog-save",
            "vertex:allow-sessions-list",
            "vertex:allow-sessions-upsert",
            "vertex:allow-sessions-remove",
            "vertex:allow-settings-get",
            "vertex:allow-settings-set",
            "vertex:allow-theme-recovery",
            "vertex:allow-use-stock-theme",
            "vertex:allow-take-open-requests",
            "vertex:allow-quit-app",
            "vertex:allow-update-token-get",
            "vertex:allow-data-get",
            "vertex:allow-data-set",
            "vertex:allow-plugins-list",
            "vertex:allow-plugin-read",
            "vertex:allow-desktop-toggle",
        ],
    ),
    (
        WindowKind::Session,
        &[
            "vertex:allow-desktop-toggle",
            "vertex:allow-desktop-serve",
            "vertex:allow-desktop-answer",
            "vertex:allow-window-open",
            "vertex:allow-dialog-open",
            "vertex:allow-dialog-save",
            "vertex:allow-sessions-list",
            "vertex:allow-sessions-upsert",
            "vertex:allow-sessions-remove",
            "vertex:allow-settings-get",
            "vertex:allow-settings-set",
            "vertex:allow-theme-recovery",
            "vertex:allow-use-stock-theme",
            "vertex:allow-trust-get",
            "vertex:allow-trust-set",
            "vertex:allow-trust-revoke",
            "vertex:allow-trust-move",
            "vertex:allow-trust-follow-edit",
            "vertex:allow-trust-pin",
            "vertex:allow-workspace-settings-get",
            "vertex:allow-workspace-settings-update",
            "vertex:allow-workspace-settings-reload",
            "vertex:allow-quit-app",
            "vertex:allow-read-text-files-batch",
            "vertex:allow-scan-directory-recursive",
            "vertex:allow-describe-paths",
            "vertex:allow-clipboard-files-get",
            "vertex:allow-clipboard-files-set",
            "vertex:allow-reveal-paths",
            "vertex:allow-trash-item",
            "vertex:allow-trash-restore",
            "vertex:allow-update-token-get",
            "vertex:allow-search-notes",
            "vertex:allow-window-message",
            "vertex:allow-data-get",
            "vertex:allow-data-set",
            "vertex:allow-plugins-list",
            "vertex:allow-plugin-read",
        ],
    ),
    (
        WindowKind::Settings,
        &[
            "vertex:allow-window-open",
            "vertex:allow-dialog-open",
            "vertex:allow-sessions-list",
            "vertex:allow-settings-get",
            "vertex:allow-settings-set",
            "vertex:allow-theme-recovery",
            "vertex:allow-use-stock-theme",
            "vertex:allow-restore-theme",
            "vertex:allow-appearance-update",
            "vertex:allow-export-theme",
            "vertex:allow-stage-theme",
            "vertex:allow-trust-get",
            "vertex:allow-trust-set",
            "vertex:allow-trust-revoke",
            "vertex:allow-trust-clear",
            "vertex:allow-trust-follow-edit",
            "vertex:allow-trust-pin",
            "vertex:allow-workspace-settings-get",
            "vertex:allow-workspace-settings-update",
            "vertex:allow-quit-app",
            "vertex:allow-restart-app",
            "vertex:allow-plugins-waiting-restart",
            "vertex:allow-read-text-files-batch",
            "vertex:allow-scan-directory-recursive",
            "vertex:allow-update-token-get",
            "vertex:allow-update-token-set",
            "vertex:allow-update-channels",
            "vertex:allow-system-fonts",
            "vertex:allow-data-get",
            "vertex:allow-data-set",
            "vertex:allow-plugins-list",
            "vertex:allow-plugin-read",
            "vertex:allow-plugin-stage",
            "vertex:allow-plugin-discard",
            "vertex:allow-plugin-install",
            "vertex:allow-plugin-remove",
            "vertex:allow-plugin-readme",
            "vertex:allow-plugin-source-resolve",
            "vertex:allow-plugin-updates",
            "vertex:allow-desktop-toggle",
            "vertex:allow-desktop-keys",
            "vertex:allow-login-item",
        ],
    ),
    (
        WindowKind::About,
        &[
            "vertex:allow-window-open",
            "vertex:allow-sessions-list",
            "vertex:allow-settings-get",
            "vertex:allow-settings-set",
            "vertex:allow-theme-recovery",
            "vertex:allow-use-stock-theme",
            "vertex:allow-quit-app",
            "vertex:allow-update-token-get",
        ],
    ),
    (
        // A plugin's own window: what draws it (the settings for the theme and the language, its plugin's code) and its
        // messages to its session window. No files, no sessions, no data: it asks its plugin there.
        WindowKind::Plugin,
        &[
            "vertex:allow-window-message",
            "vertex:allow-settings-get",
            "vertex:allow-theme-recovery",
            "vertex:allow-plugins-list",
            "vertex:allow-plugin-read",
        ],
    ),
    (
        // The workspaces by name, and what their windows answer. No files, no settings to write, no plugin's code.
        WindowKind::Desktop,
        &[
            "vertex:allow-window-open",
            "vertex:allow-settings-get",
            "vertex:allow-theme-recovery",
            "vertex:allow-desktop-page",
            "vertex:allow-desktop-places",
            "vertex:allow-desktop-search",
            "vertex:allow-desktop-run",
            "vertex:allow-desktop-command",
            "vertex:allow-desktop-hide",
        ],
    ),
];

/// Whether plugin `manifest` is on in a window of `kind`: the global `plugins.enabled`, and in a workspace's window
/// (`workspace`: its `.vertex/settings.json`, whether its folder is trusted) that file's, which may turn a plugin off
/// and, only when trusted, on (`applicableOverrides`). Else the manifest's default.
pub fn plugin_on(manifest: &PluginManifest, kind: WindowKind, global: &Value, workspace: Option<(&Value, bool)>) -> bool {
    if !manifest.windows.contains(&kind) {
        return false;
    }
    let switch = |plugins: &Value| plugins["enabled"].get(&manifest.id).and_then(Value::as_bool);
    if let Some((local, trusted)) = workspace {
        let plugins = &local["plugins"];
        // As in workspaceSwitches, an ignored request to turn on cannot erase a lower layer's off.
        for layer in [&plugins["composition"], plugins] {
            match switch(layer) {
                Some(false) => return false,
                Some(true) if trusted => return true,
                _ => {}
            }
        }
    }
    switch(&global["plugins"]).unwrap_or(manifest.enabled_by_default)
}

/// The plugins of `catalog` on in a window ([`plugin_on`]).
pub fn plugins_on(kind: WindowKind, catalog: &[PluginManifest], global: &Value, workspace: Option<(&Value, bool)>) -> BTreeSet<String> {
    catalog.iter().filter(|m| plugin_on(m, kind, global, workspace)).map(|m| m.id.clone()).collect()
}

/// What a window's grants are made of: its kind's base (when `base`; a session window's files under `root`), and one
/// capability per plugin in `plugins` with anything to grant. Tauri panics on an identifier it doesn't know, so the app
/// crate's test resolves these against the real ACL; a permission name outside the table is an error here.
pub fn capabilities<'a>(
    label: &str,
    kind: WindowKind,
    base: bool,
    root: Option<&Entry>,
    plugins: impl IntoIterator<Item = &'a str>,
    catalog: &[PluginManifest],
    crates: &[(&str, Grants)],
) -> Result<Vec<CapabilityBuilder>, String> {
    let mut out = Vec::new();
    if base {
        let mut capability = CapabilityBuilder::new(format!("window-{label}")).window(label);
        for permission in SHARED {
            capability = capability.permission(*permission);
        }
        if !matches!(kind, WindowKind::About | WindowKind::Plugin | WindowKind::Desktop) {
            for permission in METADATA {
                capability = scoped(capability, permission, &["**".to_owned()]);
            }
        }
        if let Some(root) = root {
            for (permission, paths) in file_scopes(&Pattern::escape(&root.path.to_string_lossy()), root.recursive) {
                capability = scoped(capability, permission, &paths);
            }
        }
        for (_, permissions) in KERNEL.iter().filter(|(k, _)| *k == kind) {
            for permission in *permissions {
                capability = capability.permission(*permission);
            }
        }
        out.push(capability);
    }
    for plugin in plugins {
        let mut capability = CapabilityBuilder::new(format!("window-{label}-plugin-{plugin}")).window(label);
        let mut any = false;
        for name in catalog.iter().filter(|m| m.id == plugin).flat_map(|m| &m.permissions) {
            let granted = PERMISSION_TABLE.get(name).ok_or_else(|| format!("plugin {plugin:?} asks for an unknown permission {name:?}"))?;
            for permission in granted {
                capability = capability.permission(permission.clone());
                any = true;
            }
            if name == "files-outside-workspace" {
                // The files every window reached before W4.
                for (permission, paths) in file_scopes("", true) {
                    capability = scoped(capability, permission, &paths);
                }
                any = true;
            }
        }
        for (_, commands) in crates.iter().filter(|(id, _)| *id == plugin).flat_map(|(_, grants)| grants.iter()).filter(|(k, _)| *k == kind) {
            for command in *commands {
                capability = capability.permission(*command);
                any = true;
            }
        }
        if any {
            out.push(capability);
        }
    }
    Ok(out)
}

/// What a window may do with files it reaches outside its root.
#[derive(Clone, Copy, PartialEq)]
pub(crate) enum Files {
    /// Picked in an Open dialog.
    Read,
    /// On the clipboard: read, and copied from (`copy_file` checks its source against its own scope).
    Paste,
    /// Picked in a Save dialog.
    Write,
}

/// Lets the window `label` reach `path` and what's under it, for `files`.
pub(crate) fn grant_files<R: Runtime>(app: &AppHandle<R>, label: &str, path: &str, files: Files) -> Result<(), String> {
    static NEXT: AtomicUsize = AtomicUsize::new(0);
    crate::reach::add(app, label, path, files != Files::Paste);
    let at = Pattern::escape(&crate::reach::canonical(std::path::Path::new(path)).to_string_lossy());
    let paths = [at.clone(), under(&at, "**")];
    let id = NEXT.fetch_add(1, Ordering::Relaxed);
    let mut capability = scoped(CapabilityBuilder::new(format!("window-{label}-files-{id}")).window(label), "fs:read-all", &paths);
    match files {
        Files::Read => {}
        Files::Paste => capability = scoped(capability, "fs:allow-copy-file", &paths),
        Files::Write => capability = scoped(capability, "fs:write-all", &paths),
    }
    app.add_capability(capability).map_err(|e| e.to_string())
}

/// Permissions are fixed at the first grant for each id, even if a workspace replaces the provider later.
#[derive(Default, Clone)]
struct Granted(BTreeMap<String, Vec<String>>);

impl Granted {
    fn matches(&self, manifest: &PluginManifest) -> bool {
        self.0.get(&manifest.id) == Some(&manifest.permissions)
    }

    fn everywhere(&self) -> bool {
        self.0.values().flatten().any(|p| p == "files-outside-workspace")
    }
}

/// The plugins' manifests (the core ones, then the installed ones), the core crates' grants, and what each label was
/// granted.
#[derive(Default)]
pub(crate) struct WindowGrants {
    core: Mutex<Vec<PluginManifest>>,
    catalog: Mutex<Vec<PluginManifest>>,
    crates: Mutex<Vec<(&'static str, Grants)>>,
    /// A label is here once its base is granted.
    granted: Mutex<HashMap<String, Granted>>,
}

fn lock<T>(m: &Mutex<T>) -> std::sync::MutexGuard<'_, T> {
    m.lock().unwrap_or_else(PoisonError::into_inner)
}

pub(crate) fn register<R: Runtime>(app: &AppHandle<R>, plugin: &'static str, grants: Grants) {
    lock(&app.state::<WindowGrants>().crates).push((plugin, grants));
}

/// The core plugins' manifests, then the installed ones (`plugins.rs`).
pub(crate) fn set_catalog<R: Runtime>(app: &AppHandle<R>, manifests: &[&str]) -> Result<(), String> {
    *lock(&app.state::<WindowGrants>().core) = manifests.iter().map(|json| PluginManifest::parse(json)).collect::<Result<Vec<_>, _>>()?;
    set_installed(app, crate::plugins::installed_manifests(app));
    Ok(())
}

/// The catalog becomes the core plugins and `installed`; an installed one with a core plugin's id is left out.
pub(crate) fn set_installed<R: Runtime>(app: &AppHandle<R>, installed: Vec<PluginManifest>) {
    let state = app.state::<WindowGrants>();
    let core = lock(&state.core).clone();
    let installed = installed.into_iter().filter(|m| !core.iter().any(|c| c.id == m.id));
    *lock(&state.catalog) = core.iter().cloned().chain(installed).collect();
}

pub(crate) fn is_core<R: Runtime>(app: &AppHandle<R>, id: &str) -> bool {
    lock(&app.state::<WindowGrants>().core).iter().any(|m| m.id == id)
}

/// Every permission `manifest` asks for is one the table knows.
pub(crate) fn check_permissions(manifest: &PluginManifest) -> Result<(), String> {
    match manifest.permissions.iter().find(|p| !PERMISSION_TABLE.contains_key(*p)) {
        Some(p) => Err(format!("it asks for an unknown permission {p:?}")),
        None => Ok(()),
    }
}

/// The session window a window belongs to: a session window itself, or a plugin's window's.
fn session_label(label: &str) -> Option<String> {
    if label.starts_with(SESSION_WINDOW_PREFIX) {
        return Some(label.to_owned());
    }
    plugin_window_parts(label).map(|(_, _, session)| format!("{SESSION_WINDOW_PREFIX}{session}"))
}

/// The workspace a session window `label` (or a plugin's window of it) has open, if it's a workspace's.
pub(crate) fn workspace_of<R: Runtime>(app: &AppHandle<R>, label: &str) -> Option<String> {
    let session = session_label(label)?;
    let uuid = session.strip_prefix(SESSION_WINDOW_PREFIX)?;
    app.state::<AppState>().session_root(app, uuid).filter(|(_, workspace)| *workspace).map(|(root, _)| root)
}

/// The catalog as the window `label` sees it: a workspace window's accepted workspace plugins replace the installed
/// ones with their ids, or join them (`plugins.rs`).
fn catalog_for<R: Runtime>(app: &AppHandle<R>, label: &str, catalog: &[PluginManifest]) -> Vec<PluginManifest> {
    let own = workspace_of(app, label).map(|root| crate::plugins::workspace_manifests(app, &root)).unwrap_or_default();
    let mut out: Vec<PluginManifest> = catalog.iter().filter(|m| !own.iter().any(|w| w.id == m.id)).cloned().collect();
    out.extend(own);
    out
}

/// The plugins on in the window `label` now, from what Rust owns: the settings, a workspace window's
/// `.vertex/settings.json` and whether its folder is trusted. A plugin's window has its plugin alone, while that's
/// on in its session window.
fn on_for<R: Runtime>(app: &AppHandle<R>, label: &str, kind: WindowKind, catalog: &[PluginManifest]) -> BTreeSet<String> {
    if kind == WindowKind::Plugin {
        let (Some((plugin, window, _)), Some(session)) = (plugin_window_parts(label), session_label(label)) else { return BTreeSet::new() };
        if !catalog.iter().any(|m| m.id == plugin && m.own_windows.iter().any(|w| w.id == window)) {
            return BTreeSet::new();
        }
        let mut on = on_for(app, &session, WindowKind::Session, catalog);
        on.retain(|id| id == plugin);
        return on;
    }
    let state = app.state::<AppState>();
    // A failed read isn't permission to grant a plugin enabled by default (or disabled only here).
    let unavailable = || {
        state.grants_pending.store(true, Ordering::Relaxed);
        BTreeSet::new()
    };
    let workspace = if let Some(root) = workspace_of(app, label) {
        let Ok(local) = crate::state::workspace_settings(&root) else { return unavailable() };
        Some((local, state.folder_trusted(app, &root)))
    } else {
        None
    };
    state.try_read_settings(app, |global| {
        plugins_on(kind, catalog, global, workspace.as_ref().map(|(local, trusted)| (local, *trusted)))
    }).unwrap_or_else(|_| unavailable())
}

/// A lazy read can outlive the setting, workspace or own window declaration that made it eligible.
pub(crate) fn check_load<R: Runtime>(app: &AppHandle<R>, label: &str, manifest: &PluginManifest) -> Result<(), String> {
    let kind = WindowKind::of(label).ok_or("unknown plugin window")?;
    if is_core(app, &manifest.id) || !on_for(app, label, kind, std::slice::from_ref(manifest)).contains(&manifest.id) {
        return Err(format!("{} is not enabled in this window", manifest.id));
    }
    let state = app.state::<WindowGrants>();
    let granted = lock(&state.granted);
    if !granted.get(label).is_some_and(|plugins| plugins.matches(manifest)) {
        return Err(format!("{} needs a restart for its permissions", manifest.id));
    }
    Ok(())
}

/// What plugin `plugin`'s window `id` is made from, when the session window `caller` may open it: the plugin is on
/// there and its manifest declares the window.
pub(crate) fn own_window<R: Runtime>(app: &AppHandle<R>, caller: &str, plugin: &str, id: &str) -> Option<PluginWindowInfo> {
    if WindowKind::of(caller) != Some(WindowKind::Session) {
        return None;
    }
    let catalog = catalog_for(app, caller, &lock(&app.state::<WindowGrants>().catalog));
    if !on_for(app, caller, WindowKind::Session, &catalog).contains(plugin) {
        return None;
    }
    let manifest = catalog.iter().find(|m| m.id == plugin)?;
    Some(PluginWindowInfo {
        window: manifest.own_windows.iter().find(|w| w.id == id)?.clone(),
        name: if manifest.name.is_empty() { manifest.id.clone() } else { manifest.name.clone() },
        root: workspace_of(app, caller),
    })
}

/// Adds what the window `label` isn't granted yet: its base, before it's first built, and the plugins on for it.
pub(crate) fn grant_window<R: Runtime>(app: &AppHandle<R>, label: &str) -> Result<(), String> {
    let kind = WindowKind::of(label).ok_or_else(|| format!("no grant for a window labelled {label:?}"))?;
    let state = app.state::<WindowGrants>();
    let catalog = catalog_for(app, label, &lock(&state.catalog));
    let crates = lock(&state.crates);
    // Held throughout, so two callers can't add the same grant twice.
    let mut granted = lock(&state.granted);
    let base = !granted.contains_key(label);
    // Fixed at the first grant: what the window reaches never follows a later change of its session's root.
    let root = if base { crate::reach::session_root(app, label) } else { None };
    let on = on_for(app, label, kind, &catalog);
    let had = granted.entry(label.to_owned()).or_default();
    let new: Vec<_> = catalog.iter().filter(|m| on.contains(&m.id) && !had.0.contains_key(&m.id)).collect();
    for capability in capabilities(label, kind, base, root.as_ref(), new.iter().map(|m| m.id.as_str()), &catalog, &crates)? {
        app.add_capability(capability).map_err(|e| e.to_string())?;
    }
    had.0.extend(new.into_iter().map(|m| (m.id.clone(), m.permissions.clone())));
    Ok(())
}

/// Whether a plugin granted to the window `label` asks for `files-outside-workspace`: it reaches every file.
pub(crate) fn everywhere<R: Runtime>(app: &AppHandle<R>, label: &str) -> bool {
    let state = app.state::<WindowGrants>();
    let granted = lock(&state.granted);
    granted.get(label).is_some_and(Granted::everywhere)
}

/// After a change to what's on (the settings, a workspace's, trust): grants every open window the plugins newly on for
/// it, before the windows hear of the change.
pub(crate) fn regrant<R: Runtime>(app: &AppHandle<R>) {
    for label in app.webview_windows().into_keys() {
        if let Err(e) = grant_window(app, &label) {
            eprintln!("[grants] {label}: {e}");
        }
    }
}

/// A window keeps its old grants until restart, including after an update changes a plugin's permissions.
#[tauri::command]
pub(crate) fn plugins_waiting_restart<R: Runtime>(app: AppHandle<R>) -> Vec<String> {
    let state = app.state::<WindowGrants>();
    let catalog = lock(&state.catalog).clone();
    let granted = lock(&state.granted).clone();
    let mut waiting = BTreeSet::new();
    for (label, had) in granted {
        let Some(kind) = WindowKind::of(&label) else { continue };
        let current = catalog_for(&app, &label, &catalog);
        let on = on_for(&app, &label, kind, &current);
        for id in had.0.keys() {
            if !on.contains(id) || !current.iter().any(|m| &m.id == id && had.matches(m)) {
                waiting.insert(id.clone());
            }
        }
    }
    waiting.into_iter().collect()
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    fn manifest(json: Value) -> PluginManifest {
        PluginManifest::parse(&json.to_string()).unwrap()
    }

    #[test]
    fn a_plugin_is_on_by_its_settings_and_only_in_its_windows() {
        let graph = manifest(json!({"id": "graph", "name": "Graph", "version": "1", "apiVersion": 1}));
        let off_by_default = manifest(json!({"id": "quiet", "windows": ["main", "session"], "enabledByDefault": false}));
        let none = json!({});
        assert!(plugin_on(&graph, WindowKind::Session, &none, None));
        assert!(!plugin_on(&graph, WindowKind::Main, &none, None));
        assert!(!plugin_on(&off_by_default, WindowKind::Main, &none, None));
        assert!(plugin_on(&off_by_default, WindowKind::Main, &json!({"plugins": {"enabled": {"quiet": true}}}), None));
        assert!(!plugin_on(&graph, WindowKind::Session, &json!({"plugins": {"enabled": {"graph": false}}}), None));
    }

    #[test]
    fn a_workspace_turns_a_plugin_off_always_and_on_only_when_trusted() {
        let graph = manifest(json!({"id": "graph"}));
        let global_off = json!({"plugins": {"enabled": {"graph": false}}});
        let local_on = json!({"plugins": {"enabled": {"graph": true}}});
        let local_off = json!({"plugins": {"enabled": {"graph": false}}});
        assert!(!plugin_on(&graph, WindowKind::Session, &json!({}), Some((&local_off, false))));
        assert!(!plugin_on(&graph, WindowKind::Session, &global_off, Some((&local_on, false))));
        assert!(plugin_on(&graph, WindowKind::Session, &global_off, Some((&local_on, true))));
        assert!(!plugin_on(&graph, WindowKind::Session, &json!({}), Some((&local_off, true))));
    }

    #[test]
    fn composition_overrides_only_workspace_switches_allowed_by_trust() {
        let graph = manifest(json!({"id": "graph"}));
        let global = json!({"plugins": {"enabled": {"graph": true}, "composition": {"enabled": {"graph": false}}}});
        let mut local = json!({"plugins": {"enabled": {"graph": false}, "composition": {"enabled": {"graph": true}}}});
        let on = |local: &Value, trusted| plugin_on(&graph, WindowKind::Session, &global, Some((local, trusted)));
        assert!(plugin_on(&graph, WindowKind::Session, &global, None));
        assert!(!on(&local, false));
        assert!(on(&local, true));
        assert!(!plugin_on(&graph, WindowKind::Main, &global, Some((&local, true))));
        local["plugins"]["composition"]["enabled"]["graph"] = json!("true");
        assert!(!on(&local, true));
        local["plugins"]["composition"] = Value::Null;
        assert!(!on(&local, true));
        let muted = json!({"plugins": {"enabled": {"graph": true}, "composition": {"enabled": {"graph": false}}}});
        assert!(!on(&muted, false));
        assert!(!on(&muted, true));
    }

    #[test]
    fn a_plugins_grant_is_its_permissions_and_its_crates_commands() {
        const GIT: Grants = &[(WindowKind::Session, &["vertex-git:allow-git-status"]), (WindowKind::Main, &["vertex-git:allow-git-clone"])];
        let crates: &[(&str, Grants)] = &[("git", GIT)];
        let catalog = [
            manifest(json!({"id": "fetcher", "windows": ["main"], "permissions": ["network", "secrets"]})),
            manifest(json!({"id": "git", "windows": ["main", "session"]})),
        ];
        let on = plugins_on(WindowKind::Main, &catalog, &json!({}), None);
        assert_eq!(on, BTreeSet::from(["fetcher".to_owned(), "git".to_owned()]));
        assert_eq!(capabilities("main", WindowKind::Main, false, None, on.iter().map(String::as_str), &catalog, crates).unwrap().len(), 2);
        assert!(plugins_on(WindowKind::Main, &catalog, &json!({"plugins": {"enabled": {"git": false}}}), None).len() == 1);

        let unknown = [manifest(json!({"id": "odd", "permissions": ["camera"]}))];
        let Err(error) = capabilities("session-a", WindowKind::Session, false, None, ["odd"], &unknown, &[]) else { panic!("an unknown permission was granted") };
        assert!(error.contains("camera"), "{error}");
        assert!(capabilities("session-a", WindowKind::Session, false, None, ["plain"], &[manifest(json!({"id": "plain"}))], &[]).unwrap().is_empty());
    }

    #[test]
    fn replacing_a_provider_cannot_reinterpret_a_live_file_grant() {
        let local = manifest(json!({"id":"reader", "provides":"reader@1"}));
        let broad = manifest(json!({"id":"reader", "provides":"reader@1", "permissions":["files-outside-workspace"]}));
        let grant = |m: &PluginManifest| Granted(BTreeMap::from([(m.id.clone(), m.permissions.clone())]));
        let live = grant(&local);
        assert!(!live.matches(&broad));
        assert!(!live.everywhere());
        let after_restart = grant(&broad);
        assert!(after_restart.everywhere());
        assert!(!after_restart.matches(&local), "a narrower replacement also requires restart");
    }

    #[test]
    fn the_table_names_what_manifests_may_ask_for() {
        let names: Vec<&str> = PERMISSION_TABLE.keys().map(String::as_str).collect();
        assert_eq!(names, ["files-outside-workspace", "network", "notifications", "secrets"]);
    }
}
