//! Single writer for state shared by every window.
//!
//! Webviews never write `sessions.json` / `settings.json` / `trust.json` / a workspace's `.vertex/settings.json`
//! themselves: Rust serializes changes under a mutex and publishes them only after the write succeeds.

use serde_json::{Map, Value};
use std::collections::{HashMap, HashSet, VecDeque};
use std::fs::File;
use std::io::{Read, Write};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Mutex;
use tauri::{AppHandle, Emitter, Manager, Runtime};

pub const SESSIONS_FILE: &str = "sessions.json";
pub const SETTINGS_FILE: &str = "settings.json";
pub const TRUST_FILE: &str = "trust.json";
/// Left by `restart_app`: the next launch reopens the windows that were open, whatever the recovery setting.
const RESTART_FILE: &str = "restarting";
pub const EVENT_SESSIONS_CHANGED: &str = "vertex://sessions-changed";
pub const EVENT_SETTINGS_CHANGED: &str = "vertex://settings-changed";
pub const EVENT_TRUST_CHANGED: &str = "vertex://trust-changed";
pub const EVENT_WORKSPACE_SETTINGS_CHANGED: &str = "vertex://workspace-settings-changed";
pub const EVENT_OPEN_REQUESTED: &str = "vertex://open-requested";
pub const EVENT_FLUSH_REQUESTED: &str = "vertex://flush-requested";
pub const EVENT_FLUSH_DONE: &str = "vertex://flush-done";

/// On-disk layout is kept identical to the previous tauri-plugin-store files
/// (`{"data": {"openedSessions": [...]}}` and `{"settings": {...}}`) so existing users keep their state.
const SESSIONS_ROOT: &str = "data";
const SESSIONS_LIST: &str = "openedSessions";
const SETTINGS_ROOT: &str = "settings";
/// The settings as a version before 1.0 left them, beside [`SETTINGS_FILE`]: going back to one, it would put its
/// defaults over what the plugins have now. To be put back by hand.
const OLD_SETTINGS_FILE: &str = "settings.before-1.0.json";

#[derive(Default)]
pub struct AppState {
    sessions: Mutex<Option<Vec<Value>>>,
    settings: Mutex<Option<Value>>,
    /// Process-only override, independent of saved settings and workspace trust.
    theme_recovery: AtomicBool,
    trust: Mutex<Option<Value>>,
    /// Workspace root → its `.vertex/settings.json` as last read or written, to tell real changes from echoes.
    workspace: Mutex<HashMap<String, Value>>,
    /// A window got its base but couldn't yet read which plugins to grant.
    pub(crate) grants_pending: AtomicBool,
    open_queue: Mutex<VecDeque<String>>,
    /// Set once the app starts quitting: windows destroyed from then on keep their session's `open`.
    quitting: AtomicBool,
    /// [`crate::api::on_settings_change`]'s callbacks, run after each save of the global settings.
    settings_listeners: Mutex<Vec<SettingsListener>>,
    /// [`crate::api::program_setting`]'s JSON pointers: settings naming a program Rust runs.
    program_settings: Mutex<Vec<String>>,
}

type SettingsListener = Box<dyn Fn(&Value, &Value) + Send + Sync>;

fn store_path<R: Runtime>(app: &AppHandle<R>, file: &str) -> Result<PathBuf, String> {
    let dir = app.path().app_data_dir().map_err(|e| e.to_string())?;
    std::fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    Ok(dir.join(file))
}

/// A missing file is a first run. A dangling link, failed open or busy store isn't.
fn lock_store(path: &Path, exclusive: bool) -> Result<Option<File>, String> {
    let file = match File::open(path) {
        Ok(file) => file,
        Err(e) if e.kind() == std::io::ErrorKind::NotFound && !path.is_symlink() => return Ok(None),
        Err(e) => return Err(format!("{path:?}: {e}")),
    };
    let lock = if exclusive { file.try_lock() } else { file.try_lock_shared() };
    lock.map_err(|e| format!("{path:?} locked: {e}"))?;
    Ok(Some(file))
}

pub(crate) fn read_bytes(path: &Path) -> Result<Option<Vec<u8>>, String> {
    let Some(mut file) = lock_store(path, false)? else { return Ok(None) };
    let mut bytes = Vec::new();
    file.read_to_end(&mut bytes).map_err(|e| format!("{path:?}: {e}"))?;
    Ok(Some(bytes))
}

fn read_json(path: &Path) -> Result<Option<Value>, String> {
    read_bytes(path)?.map(|bytes| serde_json::from_slice(&bytes).map_err(|e| format!("{path:?}: {e}"))).transpose()
}

fn load_settings(path: &Path) -> Result<Value, String> {
    let Some(mut stored) = read_json(path)? else { return Ok(Value::Null) };
    let copy = path.with_file_name(OLD_SETTINGS_FILE);
    // The first copy stays: a later one may be what the old version made of them.
    if stored.get(SETTINGS_ROOT).is_some_and(|s| s.is_object() && s.get("plugins").is_none()) && !copy.exists() {
        if let Err(e) = write_atomic(&copy, &stored) {
            eprintln!("[settings] couldn't keep a copy of the old ones: {e}");
        }
    }
    let mut settings = stored.get_mut(SETTINGS_ROOT).filter(|s| s.is_object()).map(Value::take)
        .ok_or_else(|| format!("{path:?}: expected a settings object"))?;
    move_legacy(&mut settings)?;
    Ok(settings)
}

/// Settings from before AI and git were plugins, at the places Rust reads them; the frontend's `LEGACY_PATHS` moves the
/// rest. The file follows with the next save: until then AI would know no provider, and that save would be refused for
/// choosing git's program anew ([`check_programs`]).
fn move_legacy(settings: &mut Value) -> Result<(), String> {
    for (from, plugin) in [("aiConfig", "ai"), ("gitConfig", "git")] {
        let Some(value) = settings.as_object_mut().and_then(|s| s.remove(from)) else { continue };
        if settings.pointer(&format!("/plugins/config/{plugin}")).is_none() {
            set_setting_path(settings, &format!("plugins.config.{plugin}"), value)?;
        }
    }
    Ok(())
}

fn load_sessions(path: &Path) -> Result<Vec<Value>, String> {
    let Some(mut stored) = read_json(path)? else { return Ok(Vec::new()) };
    match stored.get_mut(SESSIONS_ROOT).and_then(|d| d.get_mut(SESSIONS_LIST)).map(Value::take) {
        Some(Value::Array(list)) => Ok(sanitize_sessions(list)),
        _ => Err(format!("{path:?}: expected a data.openedSessions array")),
    }
}

fn load_trust(path: &Path) -> Result<Value, String> {
    if let Some(stored) = read_json(path)? {
        return if TRUST_KINDS.iter().all(|key| stored.get(*key).is_some_and(Value::is_object)) {
            Ok(stored)
        } else {
            Err(format!("{path:?}: expected folders and files objects"))
        };
    }
    // Only a missing trust store permits migration; never resurrect revoked records on a failed read.
    let migrated = migrate_trust(&load_settings(&path.with_file_name(SETTINGS_FILE))?);
    write_atomic(path, &migrated)?;
    Ok(migrated)
}

/// Don't cache a failed read: the next call can retry after a repair or unlock.
fn loaded<T>(slot: &mut Option<T>, load: impl FnOnce() -> Result<T, String>) -> Result<&mut T, String> {
    if slot.is_none() {
        *slot = Some(load()?);
    }
    Ok(slot.as_mut().unwrap())
}

pub(crate) fn mark_restart<R: Runtime>(app: &AppHandle<R>) -> Result<(), String> {
    std::fs::write(store_path(app, RESTART_FILE)?, b"").map_err(|e| e.to_string())
}

/// Whether this launch follows `restart_app` (answers once).
pub(crate) fn take_restart<R: Runtime>(app: &AppHandle<R>) -> bool {
    store_path(app, RESTART_FILE).is_ok_and(|p| std::fs::remove_file(p).is_ok())
}

/// Write via temp file + rename so a crash mid-write never leaves a truncated store.
pub fn write_atomic(path: &Path, value: &Value) -> Result<(), String> {
    write_store(path, value)
}

/// Never truncate an existing temp file (or follow a link planted at its name).
pub fn write_bytes_atomic(path: &Path, bytes: &[u8]) -> Result<(), String> {
    let _lock = lock_store(path, true)?;
    replace_locked(path, bytes)
}

/// Caller holds the destination lock from before reading the value being replaced.
fn replace_locked(path: &Path, bytes: &[u8]) -> Result<(), String> {
    let tmp = path.with_file_name(format!(".vertex-{}.tmp", uuid::Uuid::new_v4()));
    let mut file = File::create_new(&tmp).map_err(|e| format!("{path:?}: {e}"))?;
    let written = file.write_all(bytes);
    drop(file);
    written.and_then(|_| std::fs::rename(&tmp, path)).map_err(|e| {
        let _ = std::fs::remove_file(&tmp);
        format!("{path:?}: {e}")
    })
}

/// Keep the last committed value on any failure, including a refused rename.
fn commit<T>(current: &mut T, next: T, write: impl FnOnce(&T) -> Result<(), String>) -> Result<T, String> {
    write(&next)?;
    Ok(std::mem::replace(current, next))
}

fn write_store(path: &Path, value: &impl serde::Serialize) -> Result<(), String> {
    write_bytes_atomic(path, &serde_json::to_vec_pretty(value).map_err(|e| e.to_string())?)
}

fn update_sessions<T>(path: &Path, list: &mut Vec<Value>, edit: impl FnOnce(&mut Vec<Value>) -> Result<T, String>) -> Result<T, String> {
    let mut next = list.clone();
    let out = edit(&mut next)?;
    commit(list, next, |sessions| {
        let data = HashMap::from([(SESSIONS_LIST, sessions)]);
        write_store(path, &HashMap::from([(SESSIONS_ROOT, data)]))
    })?;
    Ok(out)
}

/// A store changed (with its lock released): the windows' grants follow first, so a plugin it turns on may call its
/// commands as soon as its window hears, then every window hears.
fn changed<R: Runtime>(app: &AppHandle<R>, event: &str, payload: impl serde::Serialize + Clone) -> Result<(), String> {
    crate::grants::regrant(app);
    app.emit(event, payload).map_err(|e| e.to_string())
}

/// Tauri's Any listeners also see targeted emits. Send only an invalidation, never workspace paths or values.
pub(crate) fn notify_workspace<R: Runtime>(app: &AppHandle<R>, root: &str, event: &str, payload: impl serde::Serialize) -> tauri::Result<()> {
    for label in app.webview_windows().keys() {
        if label.starts_with(crate::api::SESSION_WINDOW_PREFIX) && crate::grants::workspace_of(app, label).as_deref() == Some(root) {
            app.emit_to(label.as_str(), &format!("{event}/{label}"), &payload)?;
        }
    }
    Ok(())
}

fn workspace_changed<R: Runtime>(app: &AppHandle<R>, root: &str) -> Result<(), String> {
    crate::grants::regrant(app);
    notify_workspace(app, root, EVENT_WORKSPACE_SETTINGS_CHANGED, ()).map_err(|e| e.to_string())?;
    // Settings may be editing a closed workspace. It re-reads only its own selected scope.
    let settings = crate::windows::SETTINGS_WINDOW;
    app.emit_to(settings, &format!("{EVENT_WORKSPACE_SETTINGS_CHANGED}/{settings}"), ()).map_err(|e| e.to_string())
}

fn session_uuid(v: &Value) -> Option<&str> {
    v.get("uuid").and_then(Value::as_str)
}

/// Recents kept past these counts only while open or pinned; the oldest go first.
const RECENT_WORKSPACES: usize = 50;
const RECENT_FILES: usize = 20;

fn now_ms() -> u64 {
    std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map_or(0, |d| d.as_millis() as u64)
}

/// `YYYY-MM-DDTHH:MM:SS[.sss]Z` (a JS `Date` as JSON) as Unix milliseconds.
fn iso_millis(s: &str) -> Option<u64> {
    let n = |at: std::ops::Range<usize>| s.get(at)?.parse::<i64>().ok();
    let (y, m, d) = (n(0..4)?, n(5..7)?, n(8..10)?);
    let (hh, mm, ss) = (n(11..13)?, n(14..16)?, n(17..19)?);
    let ms = if s.as_bytes().get(19) == Some(&b'.') { n(20..23).unwrap_or(0) } else { 0 };
    // Days since 1970-01-01 from a civil date (Howard Hinnant's `days_from_civil`).
    let y = if m <= 2 { y - 1 } else { y };
    let era = y.div_euclid(400);
    let yoe = y - era * 400;
    let doy = (153 * (if m > 2 { m - 3 } else { m + 9 }) + 2) / 5 + d - 1;
    let days = era * 146_097 + yoe * 365 + yoe / 4 - yoe / 100 + doy - 719_468;
    u64::try_from((((days * 24 + hh) * 60 + mm) * 60 + ss) * 1000 + ms).ok()
}

fn flag(s: &Value, key: &str) -> bool {
    s.get(key).and_then(Value::as_bool).unwrap_or(false)
}

fn last_opened(s: &Value) -> u64 {
    s.get("lastOpened").and_then(Value::as_u64).unwrap_or(0)
}

/// Run once, when `sessions.json` is read at launch:
/// - drop entries missing required fields, and all but the first per (type, root path);
/// - migrate old entries (`lastUpdated` becomes `lastOpened`; `trustedDeviceIds` goes);
/// - turn `open` (left set by the last quit or a crash) into `reopen`, for recovery; nothing is open yet;
/// - keep open and pinned ones, and the newest [`RECENT_WORKSPACES`] / [`RECENT_FILES`] of the rest.
///
/// Old entries have no `open`, so the first launch after this reopens nothing.
pub fn sanitize_sessions(list: Vec<Value>) -> Vec<Value> {
    let mut seen = HashSet::new();
    let mut list: Vec<Value> = list
        .into_iter()
        .filter(|s| {
            let (Some(uuid), Some(kind), Some(root)) = (
                session_uuid(s),
                s.get("sessionType").and_then(Value::as_str),
                s.get("rootFileOrFolderAbsolutePath")
                    .and_then(Value::as_str),
            ) else {
                return false;
            };
            !uuid.is_empty() && !root.is_empty() && seen.insert(format!("{kind}:{root}"))
        })
        .map(|mut s| {
            let o = s.as_object_mut().unwrap();
            if !o.get("lastOpened").is_some_and(Value::is_u64) {
                let at = o.get("lastUpdated").and_then(Value::as_str).and_then(iso_millis).unwrap_or(0);
                o.insert("lastOpened".into(), at.into());
            }
            o.remove("lastUpdated");
            o.remove("trustedDeviceIds");
            let reopen = o.get("open").and_then(Value::as_bool).unwrap_or(false);
            o.insert("reopen".into(), reopen.into());
            o.insert("open".into(), false.into());
            s
        })
        .collect();
    list.sort_by_key(|s| std::cmp::Reverse(last_opened(s)));
    let mut kept: HashMap<String, usize> = HashMap::new();
    list.retain(|s| {
        if flag(s, "reopen") || flag(s, "pinned") {
            return true;
        }
        let kind = s.get("sessionType").and_then(Value::as_str).unwrap_or_default();
        let count = kept.entry(kind.to_owned()).or_default();
        *count += 1;
        *count <= if kind == "workspace" { RECENT_WORKSPACES } else { RECENT_FILES }
    });
    list
}

/// Insert or merge one session by uuid. Returns the merged session. `open` and `reopen` are Rust's (see
/// [`mark_session_window`]): a webview's copy is ignored, and a new session starts closed.
pub fn upsert_session(list: &mut Vec<Value>, mut session: Value) -> Result<Value, String> {
    let uuid = session_uuid(&session)
        .ok_or("session has no uuid")?
        .to_owned();
    if let Some(o) = session.as_object_mut() {
        o.remove("open");
        o.remove("reopen");
    }
    match list
        .iter_mut()
        .find(|s| session_uuid(s) == Some(uuid.as_str()))
    {
        Some(existing) => {
            merge(existing, session);
            Ok(existing.clone())
        }
        None => {
            session["open"] = false.into();
            list.push(session.clone());
            Ok(session)
        }
    }
}

/// A session window opened (`open`) or closed: its session's `open`, and `lastOpened` = `now`.
/// Returns whether a session matched.
pub fn mark_session_window(list: &mut [Value], uuid: &str, open: bool, now: u64) -> bool {
    let Some(s) = list.iter_mut().find(|s| session_uuid(s) == Some(uuid)) else {
        return false;
    };
    s["open"] = open.into();
    s["lastOpened"] = now.into();
    true
}

/// Shallow-merge `patch` into `target` (objects only); nested objects are replaced, not merged,
/// so a session's `context` is always written as one consistent snapshot.
fn merge(target: &mut Value, patch: Value) {
    match (target.as_object_mut(), patch) {
        (Some(t), Value::Object(p)) => {
            for (k, v) in p {
                t.insert(k, v);
            }
        }
        (_, p) => *target = p,
    }
}

/// Trusted workflow folders and files (§11), `{"folders": {path: record}, "files": {path: record}}`. Kept out of
/// settings so a stale settings save from another window can't bring back a revoked entry, and so a workspace's
/// own settings can never touch it. Records are opaque here; the frontend sanitizes them.
const TRUST_KINDS: [&str; 2] = ["folders", "files"];

/// The first trust store: `settings.workflowConfig.trustedWorkspaces` become folders trusted with their
/// subfolders. Per-program (hash) records are dropped; they name no path.
pub fn migrate_trust(settings: &Value) -> Value {
    let folders: Map<String, Value> = settings
        .pointer("/workflowConfig/trustedWorkspaces")
        .and_then(Value::as_object)
        .into_iter()
        .flatten()
        .filter_map(|(root, r)| {
            let at = r.get("trustedAt")?.as_str()?;
            Some((root.clone(), serde_json::json!({"trustedAt": at, "nested": true})))
        })
        .collect();
    serde_json::json!({"folders": folders, "files": {}})
}

/// Sets one entry (`record` = null removes it), so concurrent changes from different windows never overwrite
/// each other.
pub fn set_trust_entry(trust: &mut Value, kind: &str, path: String, record: Value) -> Result<(), String> {
    if !TRUST_KINDS.contains(&kind) {
        return Err(format!("unknown trust kind {kind:?}"));
    }
    if !std::path::Path::new(&path).is_absolute() {
        return Err(format!("{path:?} is not an absolute path"));
    }
    if !trust.is_object() {
        *trust = serde_json::json!({});
    }
    let list = trust
        .as_object_mut()
        .unwrap()
        .entry(kind)
        .or_insert_with(|| Value::Object(Map::new()));
    if !list.is_object() {
        *list = Value::Object(Map::new());
    }
    let list = list.as_object_mut().unwrap();
    if record.is_null() {
        list.remove(&path);
    } else {
        list.insert(path, record);
    }
    Ok(())
}

fn under(path: &str, base: &str) -> bool {
    path.strip_prefix(base).is_some_and(|rest| rest.is_empty() || rest.starts_with('/'))
}

/// The trusted folder whose record covers `folder`: its own, or a parent's that covers its subfolders (`nested`). The
/// frontend's `folderTrustedBy`.
pub fn trusted_folder(trust: &Value, folder: &str) -> Option<String> {
    let normalized = trust_path(folder);
    let own = normalized.as_str();
    let record = |at: &str| trust.pointer("/folders").and_then(|f| f.get(at)).filter(|r| r.get("trustedAt").is_some_and(Value::is_string));
    let mut at = own;
    loop {
        if record(at).is_some_and(|r| at == own || r.get("nested") == Some(&Value::Bool(true))) {
            return Some(at.to_owned());
        }
        let parent = match at.rfind('/') {
            Some(0) | None => "/",
            Some(i) => &at[..i],
        };
        if parent == at {
            return None;
        }
        at = parent;
    }
}

/// Whether `folder` is trusted, for which plugins a workspace may turn on.
pub fn folder_trusted(trust: &Value, folder: &str) -> bool {
    trusted_folder(trust, folder).is_some()
}

/// A path as trust records key it: `/` separators, no trailing slash (the frontend's `normalizeTrustPath`).
pub fn trust_path(path: &str) -> String {
    let normalized = path.replace('\\', "/");
    match normalized.trim_end_matches('/') {
        "" => normalized[..1.min(normalized.len())].to_owned(),
        trimmed => trimmed.to_owned(),
    }
}

/// What a workspace plugin's pin is keyed by: its folder, `<root>/.vertex/plugins/<id>`.
pub fn plugin_pin_path(root: &str, id: &str) -> String {
    format!("{}/.vertex/plugins/{id}", trust_path(root))
}

/// The hash workspace `root`'s plugin `id` was accepted with: pinned in the record of the trusted folder covering `root`.
pub fn plugin_pin(trust: &Value, root: &str, id: &str) -> Option<String> {
    let folder = trusted_folder(trust, root)?;
    trust.pointer("/folders")?.get(&folder)?.get("files")?.get(plugin_pin_path(root, id))?.as_str().map(str::to_owned)
}

fn rename_keys(list: &mut Map<String, Value>, from: &str, to: &str) {
    let moved: Vec<String> = list.keys().filter(|k| under(k, from)).cloned().collect();
    for key in moved {
        let record = list.remove(&key).unwrap();
        list.insert(format!("{to}{}", &key[from.len()..]), record);
    }
}

/// A rename or move inside an open workspace: every trusted path at or under `from` moves to the same place
/// under `to`, so trust follows the file (or folder) instead of pointing at nothing. A folder's pinned programs
/// (`files`) move too; one moved out of its folder isn't covered by it any more and is dropped.
pub fn move_trust_paths(trust: &mut Value, from: &str, to: &str) {
    for kind in TRUST_KINDS {
        if let Some(list) = trust.get_mut(kind).and_then(Value::as_object_mut) {
            rename_keys(list, from, to);
        }
    }
    let Some(folders) = trust.get_mut("folders").and_then(Value::as_object_mut) else {
        return;
    };
    for (folder, record) in folders.iter_mut() {
        if let Some(pins) = record.get_mut("files").and_then(Value::as_object_mut) {
            rename_keys(pins, from, to);
            pins.retain(|path, _| under(path, folder) && path != folder);
        }
    }
}

/// An edit made in Vertex: a file trusted with program `from`, on its own or pinned by a folder, now holds `to`.
/// One trusted with another program was changed outside Vertex (sync, git, another app, a workflow), so it's left
/// for the next run to catch.
pub fn follow_trust_edit(trust: &mut Value, path: &str, from: &str, to: &str) {
    let to = Value::String(to.to_owned());
    let record = trust.get_mut("files").and_then(|f| f.get_mut(path));
    if let Some(record) = record.filter(|r| r.get("hash").and_then(Value::as_str) == Some(from)) {
        record["hash"] = to.clone();
    }
    let pins = trust
        .get_mut("folders")
        .and_then(Value::as_object_mut)
        .into_iter()
        .flat_map(|folders| folders.values_mut())
        .filter_map(|r| r.get_mut("files").and_then(|p| p.get_mut(path)));
    for pin in pins.filter(|p| p.as_str() == Some(from)) {
        *pin = to.clone();
    }
}

/// Pins (or, for `None`, unpins) `path`'s program in a trusted folder's record; nothing when the folder isn't trusted.
pub fn pin_trust(trust: &mut Value, folder: &str, path: &str, hash: Option<String>) -> Result<(), String> {
    if !under(path, folder) || path == folder {
        return Err(format!("{path:?} is not in {folder:?}"));
    }
    let Some(record) = trust.get_mut("folders").and_then(|f| f.get_mut(folder)).filter(|r| r.is_object()) else {
        return Ok(());
    };
    let pins = record
        .as_object_mut()
        .unwrap()
        .entry("files")
        .or_insert_with(|| Value::Object(Map::new()));
    if !pins.is_object() {
        *pins = Value::Object(Map::new());
    }
    let pins = pins.as_object_mut().unwrap();
    match hash {
        Some(hash) => pins.insert(path.to_owned(), Value::String(hash)),
        None => pins.remove(path),
    };
    Ok(())
}

const WORKSPACE_SETTINGS: [&str; 2] = [".vertex", "settings.json"];

/// `root` as a workspace folder: absolute and an existing directory.
pub fn workspace_root(root: &str) -> Result<&Path, String> {
    let root = Path::new(root);
    if !root.is_absolute() || !root.is_dir() {
        return Err(format!("{root:?} is not a workspace folder"));
    }
    Ok(root)
}

fn workspace_settings_file(root: &str) -> Result<PathBuf, String> {
    Ok(WORKSPACE_SETTINGS.iter().fold(workspace_root(root)?.to_path_buf(), |p, part| p.join(part)))
}

/// A workspace's `.vertex/settings.json` as on disk; only a missing file means no overrides.
pub(crate) fn workspace_settings(root: &str) -> Result<Value, String> {
    read_object(&workspace_settings_file(root)?)
}

fn read_object(path: &Path) -> Result<Value, String> {
    match read_json(path)? {
        None => Ok(Value::Object(Map::new())),
        Some(value @ Value::Object(_)) => Ok(value),
        Some(_) => Err(format!("{path:?}: expected a settings object")),
    }
}

fn update_workspace_settings(file: &Path, updates: Vec<(String, Value)>) -> Result<Value, String> {
    let before = read_object(file)?;
    let mut settings = before.clone();
    for (path, value) in updates {
        set_setting_path(&mut settings, &path, value)?;
    }
    if settings != before {
        std::fs::create_dir_all(file.parent().unwrap()).map_err(|e| e.to_string())?;
        write_atomic(file, &settings)?;
    }
    Ok(settings)
}

/// Sets one dotted path (`themeConfig.primaryColor`), or removes it for `null`, dropping objects that end up
/// empty, so the file only ever holds what the workspace changes.
pub fn set_setting_path(target: &mut Value, path: &str, value: Value) -> Result<(), String> {
    fn go(node: &mut Map<String, Value>, keys: &[&str], value: Value) {
        let (key, rest) = keys.split_first().unwrap();
        if rest.is_empty() {
            if value.is_null() {
                node.remove(*key);
            } else {
                node.insert((*key).to_owned(), value);
            }
            return;
        }
        if value.is_null() && !node.get(*key).is_some_and(Value::is_object) {
            return;
        }
        let child = node
            .entry((*key).to_owned())
            .or_insert_with(|| Value::Object(Map::new()));
        if !child.is_object() {
            *child = Value::Object(Map::new());
        }
        let obj = child.as_object_mut().unwrap();
        go(obj, rest, value);
        if obj.is_empty() {
            node.remove(*key);
        }
    }
    let keys: Vec<&str> = path.split('.').collect();
    if keys.iter().any(|k| k.is_empty()) {
        return Err(format!("{path:?} is not a setting path"));
    }
    if !target.is_object() {
        *target = Value::Object(Map::new());
    }
    go(target.as_object_mut().unwrap(), &keys, value);
    Ok(())
}

impl AppState {
    fn with_sessions<R: Runtime, T>(
        &self,
        app: &AppHandle<R>,
        f: impl FnOnce(&mut Vec<Value>) -> Result<T, String>,
        persist: bool,
    ) -> Result<T, String> {
        let mut guard = self.sessions.lock().map_err(|e| e.to_string())?;
        let list = loaded(&mut guard, || load_sessions(&store_path(app, SESSIONS_FILE)?))?;
        if !persist {
            return f(list);
        }
        let out = update_sessions(&store_path(app, SESSIONS_FILE)?, list, f)?;
        app.emit(EVENT_SESSIONS_CHANGED, &*list).map_err(|e| e.to_string())?;
        Ok(out)
    }

    pub(crate) fn try_read_settings<R: Runtime, T>(&self, app: &AppHandle<R>, f: impl FnOnce(&Value) -> T) -> Result<T, String> {
        let mut guard = self.settings.lock().map_err(|e| e.to_string())?;
        Ok(f(loaded(&mut guard, || load_settings(&store_path(app, SETTINGS_FILE)?))?))
    }

    fn with_trust<R: Runtime, T>(
        &self,
        app: &AppHandle<R>,
        f: impl FnOnce(&mut Value) -> Result<T, String>,
        persist: bool,
    ) -> Result<T, String> {
        let (out, saved) = {
            let mut guard = self.trust.lock().map_err(|e| e.to_string())?;
            let trust = loaded(&mut guard, || load_trust(&store_path(app, TRUST_FILE)?))?;
            if !persist {
                return f(trust);
            }
            let mut next = trust.clone();
            let out = f(&mut next)?;
            if next == *trust {
                return Ok(out);
            }
            // A failed write must not accept a plugin in memory or lose the old copy's pin.
            commit(trust, next, |value| write_atomic(&store_path(app, TRUST_FILE)?, value))?;
            (out, trust.clone())
        };
        // The pin is durable. A notification failure must not roll back only the plugin files.
        if let Err(e) = changed(app, EVENT_TRUST_CHANGED, saved) {
            eprintln!("[trust] couldn't notify windows: {e}");
        }
        Ok(out)
    }

    fn retry_grants<R: Runtime>(&self, app: &AppHandle<R>) {
        if self.grants_pending.swap(false, Ordering::Relaxed) {
            crate::grants::regrant(app);
        }
    }

    /// Reads (or first creates, migrating old settings) `trust.json`, so it exists from launch.
    pub fn ensure_trust<R: Runtime>(&self, app: &AppHandle<R>) -> Result<(), String> {
        self.with_trust(app, |_| Ok(()), false)
    }

    /// Whether the folder `root` is trusted ([`folder_trusted`]).
    pub(crate) fn folder_trusted<R: Runtime>(&self, app: &AppHandle<R>, root: &str) -> bool {
        self.with_trust(app, |t| Ok(folder_trusted(t, root)), false).unwrap_or_else(|_| {
            self.grants_pending.store(true, Ordering::Relaxed);
            false
        })
    }

    /// The hash workspace `root`'s plugin `id` was accepted with ([`plugin_pin`]); none when `root` isn't trusted.
    pub(crate) fn plugin_pin<R: Runtime>(&self, app: &AppHandle<R>, root: &str, id: &str) -> Option<String> {
        self.with_trust(app, |t| Ok(plugin_pin(t, root, id)), false).ok().flatten()
    }

    /// Accepts workspace `root`'s plugin `id` as `hash` (`None` forgets it), in the trusted folder covering `root`.
    pub(crate) fn pin_plugin<R: Runtime>(&self, app: &AppHandle<R>, root: &str, id: &str, hash: Option<String>) -> Result<(), String> {
        self.with_trust(
            app,
            |t| match trusted_folder(t, root) {
                Some(folder) => pin_trust(t, &folder, &plugin_pin_path(root, id), hash),
                None => Err(format!("{root:?} isn't trusted")),
            },
            true,
        )
    }

    pub(crate) fn sessions<R: Runtime, T>(&self, app: &AppHandle<R>, f: impl FnOnce(&[Value]) -> T) -> Result<T, String> {
        self.with_sessions(app, |list| Ok(f(list)), false)
    }

    /// Session `uuid`'s root, and whether it's a workspace's (else a single file's).
    pub(crate) fn session_root<R: Runtime>(&self, app: &AppHandle<R>, uuid: &str) -> Option<(String, bool)> {
        self.with_sessions(
            app,
            |list| {
                Ok(list.iter().find(|s| session_uuid(s) == Some(uuid)).and_then(|s| {
                    let root = s.get("rootFileOrFolderAbsolutePath")?.as_str()?.to_owned();
                    Some((root, s.get("sessionType").and_then(Value::as_str) == Some("workspace")))
                }))
            },
            false,
        )
        .ok()
        .flatten()
    }

    /// Every workspace's root in `sessions.json`.
    pub(crate) fn workspace_roots<R: Runtime>(&self, app: &AppHandle<R>) -> Vec<String> {
        self.with_sessions(
            app,
            |list| {
                Ok(list
                    .iter()
                    .filter(|s| s.get("sessionType").and_then(Value::as_str) == Some("workspace"))
                    .filter_map(|s| s.get("rootFileOrFolderAbsolutePath")?.as_str().map(str::to_owned))
                    .collect())
            },
            false,
        )
        .unwrap_or_default()
    }

    /// Read-only API projections default to no config when unavailable, never a writable cached default.
    pub(crate) fn read_settings<R: Runtime, T: Default>(&self, app: &AppHandle<R>, f: impl FnOnce(&Value) -> T) -> T {
        self.try_read_settings(app, f).unwrap_or_default()
    }

    pub(crate) fn on_settings_change(&self, f: SettingsListener) {
        self.settings_listeners.lock().unwrap_or_else(std::sync::PoisonError::into_inner).push(f);
    }

    pub(crate) fn add_program_setting(&self, pointer: String) {
        self.program_settings.lock().unwrap_or_else(std::sync::PoisonError::into_inner).push(pointer);
    }

    /// From now on, a destroyed session window is the app quitting, not the user closing it.
    pub fn set_quitting(&self) {
        self.quitting.store(true, Ordering::SeqCst);
    }

    /// Whether `uuid` is a session in `sessions.json` (a session window may only be opened for one).
    pub fn has_session<R: Runtime>(&self, app: &AppHandle<R>, uuid: &str) -> bool {
        self.with_sessions(app, |list| Ok(list.iter().any(|s| s.get("uuid").and_then(Value::as_str) == Some(uuid))), false)
            .unwrap_or(false)
    }

    /// The sessions whose window was open when the app last quit and whose folder or file is still there, as
    /// `(uuid, root)`, oldest first (as recovery reopens them, so the newest ends up in front).
    pub(crate) fn reopenable<R: Runtime>(&self, app: &AppHandle<R>) -> Vec<(String, String)> {
        self.with_sessions(
            app,
            |list| {
                Ok(list
                    .iter()
                    .rev()
                    .filter(|s| flag(s, "reopen"))
                    .filter_map(|s| Some((session_uuid(s)?.to_owned(), s.get("rootFileOrFolderAbsolutePath")?.as_str()?.to_owned())))
                    .filter(|(_, root)| Path::new(root).exists())
                    .collect())
            },
            false,
        )
        .unwrap_or_default()
    }

    /// A `session-{uuid}` window was created (`open`) or destroyed; a destroy while quitting changes nothing,
    /// so the session stays `open` and the next launch reopens it.
    pub fn session_window<R: Runtime>(&self, app: &AppHandle<R>, uuid: &str, open: bool) {
        if !open && self.quitting.load(Ordering::SeqCst) {
            return;
        }
        if let Err(e) = self.with_sessions(app, |l| Ok(mark_session_window(l, uuid, open, now_ms())), true) {
            eprintln!("[state] could not mark session {uuid} {}: {e}", if open { "open" } else { "closed" });
        }
    }

    /// Last time's windows are only the first start window's to reopen.
    pub(crate) fn forget_reopen<R: Runtime>(&self, app: &AppHandle<R>) {
        if self.quitting.load(Ordering::SeqCst) || !self.sessions(app, |l| l.iter().any(|s| flag(s, "reopen"))).unwrap_or(false) {
            return;
        }
        let forgotten = self.with_sessions(app, |l| {
            l.iter_mut().for_each(|s| s["reopen"] = false.into());
            Ok(())
        }, true);
        if let Err(e) = forgotten {
            eprintln!("[state] could not forget last time's windows: {e}");
        }
    }

    pub fn push_open_request<R: Runtime>(&self, app: &AppHandle<R>, path: String) {
        if let Ok(mut q) = self.open_queue.lock() {
            q.push_back(path);
        }
        // Wake the start window; it drains the queue, now or once it's there, so a missed event loses nothing.
        let _ = app.emit(EVENT_OPEN_REQUESTED, ());
        crate::windows::ensure_main(app);
    }
}

#[tauri::command]
pub fn sessions_list<R: Runtime>(
    app: AppHandle<R>,
    state: tauri::State<'_, AppState>,
) -> Result<Vec<Value>, String> {
    state.with_sessions(&app, |l| Ok(l.clone()), false)
}

#[tauri::command]
pub fn sessions_upsert<R: Runtime>(
    app: AppHandle<R>,
    state: tauri::State<'_, AppState>,
    session: Value,
) -> Result<Value, String> {
    state.with_sessions(&app, |l| upsert_session(l, session), true)
}

#[tauri::command]
pub fn sessions_remove<R: Runtime>(
    app: AppHandle<R>,
    state: tauri::State<'_, AppState>,
    uuid: String,
) -> Result<(), String> {
    state.with_sessions(
        &app,
        |l| {
            // A stale toast or another window's recent list must not drop a live session's context.
            if l.iter().any(|s| session_uuid(s) == Some(uuid.as_str()) && flag(s, "open")) {
                return Err("cannot remove an open session".into());
            }
            l.retain(|s| session_uuid(s) != Some(uuid.as_str()));
            Ok(())
        },
        true,
    )
}

#[tauri::command]
pub fn theme_recovery(state: tauri::State<'_, AppState>) -> bool {
    state.theme_recovery.load(Ordering::SeqCst)
}

fn set_theme_recovery<R: Runtime>(app: &AppHandle<R>, active: bool) -> Result<(), String> {
    app.state::<AppState>().theme_recovery.store(active, Ordering::SeqCst);
    app.emit("vertex://theme-recovery-changed", ()).map_err(|e| e.to_string())
}

/// From the native View menu or a `--safe-theme` launch.
#[tauri::command]
pub fn use_stock_theme<R: Runtime>(app: AppHandle<R>) -> Result<(), String> {
    set_theme_recovery(&app, true)
}

/// Only the Settings window can re-enable saved CSS.
#[tauri::command]
pub fn restore_theme<R: Runtime>(app: AppHandle<R>) -> Result<(), String> {
    set_theme_recovery(&app, false)
}

#[tauri::command]
pub fn settings_get<R: Runtime>(
    app: AppHandle<R>,
    state: tauri::State<'_, AppState>,
) -> Result<Value, String> {
    let settings = state.try_read_settings(&app, Value::clone)?;
    state.retry_grants(&app);
    Ok(settings)
}

fn check_programs<R: Runtime>(webview: &tauri::Webview<R>, state: &AppState, current: &Value, settings: &Value) -> Result<(), String> {
    for pointer in state.program_settings.lock().map_err(|e| e.to_string())?.iter() {
        let path = settings.pointer(pointer).and_then(Value::as_str).unwrap_or_default();
        if !path.is_empty() && current.pointer(pointer).and_then(Value::as_str) != Some(path)
            && !crate::reach::picked(webview.app_handle(), webview.label(), path)
        {
            return Err(format!("{path:?} wasn't picked in this window: choose the program in its dialog"));
        }
    }
    Ok(())
}

fn settings_changed<R: Runtime>(app: &AppHandle<R>, state: &AppState, old: &Value, new: &Value) -> Result<(), String> {
    if let Err(e) = changed(app, EVENT_SETTINGS_CHANGED, new) {
        eprintln!("[settings] couldn't notify windows: {e}");
    }
    for f in state.settings_listeners.lock().map_err(|e| e.to_string())?.iter() {
        f(old, new);
    }
    Ok(())
}

/// Saves the global settings, then runs the [`crate::api::on_settings_change`] callbacks with the old and new value
/// before returning, so what they do (the AI plugin deleting stale keys) can't undo a call issued after this resolves.
/// A new value of a program setting ([`crate::api::program_setting`]) must be a file picked in the saving window's
/// dialog: Rust runs that program.
#[tauri::command]
pub fn settings_set<R: Runtime>(
    app: AppHandle<R>,
    webview: tauri::Webview<R>,
    state: tauri::State<'_, AppState>,
    settings: Value,
) -> Result<(), String> {
    if !settings.is_object() {
        return Err("expected a settings object".into());
    }
    let file = store_path(&app, SETTINGS_FILE)?;
    let (old, new) = {
        let mut guard = state.settings.lock().map_err(|e| e.to_string())?;
        let current = loaded(&mut guard, || load_settings(&file))?;
        check_programs(&webview, &state, current, &settings)?;
        // The next settings save drops these records. Don't lose them if migration failed at launch.
        if current.pointer("/workflowConfig/trustedWorkspaces").is_some() {
            state.ensure_trust(&app)?;
        }
        let old = commit(current, settings, |next| write_store(&file, &HashMap::from([(SETTINGS_ROOT, next)])))?;
        (old, current.clone())
    };
    settings_changed(&app, &state, &old, &new)
}

const APPEARANCE_KEYS: [&str; 2] = ["themeConfig", "advancedThemeConfig"];
const APPEARANCE_CONFLICT: &str = "appearance_conflict";

#[derive(serde::Deserialize)]
pub(crate) struct AppearanceEdit {
    base: String,
    updates: Vec<(String, Value)>,
}

enum AppearanceResult {
    Captured(String),
    Saved(Value),
}

fn locked_object(path: &Path, exclusive: bool) -> Result<(Option<File>, Value), String> {
    let Some(file) = lock_store(path, exclusive)? else { return Ok((None, Value::Object(Map::new()))) };
    let value: Value = serde_json::from_reader(std::io::BufReader::new(&file)).map_err(|e| format!("{path:?}: {e}"))?;
    if !value.is_object() {
        return Err(format!("{path:?}: expected a settings object"));
    }
    Ok((Some(file), value))
}

fn appearance_fields(settings: &Value) -> std::collections::BTreeMap<&'static str, &Value> {
    APPEARANCE_KEYS.into_iter().filter_map(|key| settings.get(key).map(|value| (key, value))).collect()
}

/// One target per save. A workspace preview also depends on User, even if its patch touches only local keys.
fn appearance_store(
    file: &Path,
    root: Option<&str>,
    trusted: bool,
    edit: Option<AppearanceEdit>,
    check_user: impl FnOnce(&Value) -> Result<(), String>,
) -> Result<AppearanceResult, String> {
    let (_global_lock, mut store) = locked_object(file, edit.is_some() && root.is_none())?;
    let user = store.get(SETTINGS_ROOT).filter(|v| v.is_object()).ok_or("User settings unavailable")?;
    if root.is_some_and(|root| Path::new(root).components().any(|c| c == std::path::Component::ParentDir)) {
        return Err("invalid workspace path".into());
    }
    let workspace = root.map(workspace_settings_file).transpose()?;
    let (_local_lock, mut local) = if let Some(path) = &workspace {
        if path.is_symlink() || path.parent().unwrap().is_symlink() {
            return Err("linked workspace settings".into());
        }
        locked_object(path, edit.is_some())?
    } else {
        (None, Value::Null)
    };
    // Keep the raw baseline opaque to JS: no defaults, numeric conversions or lost distinction between absent and null.
    let base = serde_json::to_string(&(root, trusted, appearance_fields(user), appearance_fields(&local))).map_err(|e| e.to_string())?;
    let Some(edit) = edit else { return Ok(AppearanceResult::Captured(base)) };
    if edit.base != base {
        return Err(APPEARANCE_CONFLICT.into());
    }
    let target = if workspace.is_some() { &mut local } else { &mut store[SETTINGS_ROOT] };
    for (path, value) in edit.updates {
        let key = path.split('.').next().unwrap();
        if !APPEARANCE_KEYS.contains(&key) || path.split('.').count() > 32 {
            return Err("expected an appearance setting".into());
        }
        if workspace.is_some() && !trusted && key == "advancedThemeConfig" && !value.is_null() {
            return Err("advanced appearance requires a trusted workspace".into());
        }
        set_setting_path(target, &path, value)?;
    }
    let (path, data) = if let Some(path) = &workspace {
        std::fs::create_dir_all(path.parent().unwrap()).map_err(|e| e.to_string())?;
        (path.as_path(), &local)
    } else {
        check_user(&store[SETTINGS_ROOT])?;
        (file, &store)
    };
    replace_locked(path, &serde_json::to_vec_pretty(data).map_err(|e| e.to_string())?)?;
    Ok(AppearanceResult::Saved(if workspace.is_some() { local } else { store[SETTINGS_ROOT].take() }))
}

/// Settings only. With no edit, capture the same raw fields the conditional write will compare.
#[tauri::command]
pub(crate) fn appearance_update<R: Runtime>(
    app: AppHandle<R>,
    webview: tauri::Webview<R>,
    state: tauri::State<'_, AppState>,
    root: Option<String>,
    edit: Option<AppearanceEdit>,
) -> Result<Option<String>, String> {
    let file = store_path(&app, SETTINGS_FILE)?;
    let mut guard = state.settings.lock().map_err(|e| e.to_string())?;
    if let Some(root) = root {
        let mut cache = state.workspace.lock().map_err(|e| e.to_string())?;
        let result = state.with_trust(&app, |trust| {
            appearance_store(&file, Some(&root), folder_trusted(trust, &root), edit, |_| Ok(()))
        }, false)?;
        match result {
            AppearanceResult::Captured(base) => return Ok(Some(base)),
            AppearanceResult::Saved(local) => cache.insert(root.clone(), local),
        };
        drop(cache);
        drop(guard);
        if let Err(e) = workspace_changed(&app, &root) {
            eprintln!("[settings] couldn't notify workspace: {e}");
        }
    } else {
        let current = loaded(&mut guard, || load_settings(&file))?;
        if edit.is_some() && current.pointer("/workflowConfig/trustedWorkspaces").is_some() {
            state.ensure_trust(&app)?;
        }
        let result = appearance_store(&file, None, false, edit, |next| check_programs(&webview, &state, current, next))?;
        let new = match result {
            AppearanceResult::Captured(base) => return Ok(Some(base)),
            AppearanceResult::Saved(new) => new,
        };
        let old = std::mem::replace(current, new.clone());
        drop(guard);
        settings_changed(&app, &state, &old, &new)?;
    }
    Ok(None)
}

#[tauri::command]
pub fn trust_get<R: Runtime>(
    app: AppHandle<R>,
    state: tauri::State<'_, AppState>,
) -> Result<Value, String> {
    let trust = state.with_trust(&app, |t| Ok(t.clone()), false)?;
    state.retry_grants(&app);
    Ok(trust)
}

/// Trusts one folder or file (`kind`: `folders` or `files`; `path` absolute), in the calling window's reach.
#[tauri::command]
pub fn trust_set<R: Runtime>(
    app: AppHandle<R>,
    state: tauri::State<'_, AppState>,
    kind: String,
    path: String,
    record: Value,
) -> Result<(), String> {
    if record.is_null() {
        return Err("trust_set needs a record: trust_revoke removes one".into());
    }
    state.with_trust(&app, |t| set_trust_entry(t, &kind, path, record), true)
}

/// Revokes one folder or file. Not held to the window's reach: removing a record grants nothing, and Settings → Trust
/// lists folders trusted from windows long closed, which it can't reach.
#[tauri::command]
pub fn trust_revoke<R: Runtime>(
    app: AppHandle<R>,
    state: tauri::State<'_, AppState>,
    kind: String,
    path: String,
) -> Result<(), String> {
    state.with_trust(&app, |t| set_trust_entry(t, &kind, path, Value::Null), true)
}

#[tauri::command]
pub fn trust_clear<R: Runtime>(
    app: AppHandle<R>,
    state: tauri::State<'_, AppState>,
) -> Result<(), String> {
    state.with_trust(
        &app,
        |t| {
            *t = serde_json::json!({"folders": {}, "files": {}});
            Ok(())
        },
        true,
    )
}

/// See `move_trust_paths`. Paths are absolute.
#[tauri::command]
pub fn trust_move<R: Runtime>(
    app: AppHandle<R>,
    state: tauri::State<'_, AppState>,
    from: String,
    to: String,
) -> Result<(), String> {
    state.with_trust(
        &app,
        |t| {
            move_trust_paths(t, &from, &to);
            Ok(())
        },
        true,
    )
}

/// See `follow_trust_edit`. Compare-and-swap in Rust, so edits in quick succession can't race each other.
#[tauri::command]
pub fn trust_follow_edit<R: Runtime>(
    app: AppHandle<R>,
    state: tauri::State<'_, AppState>,
    path: String,
    from: String,
    to: String,
) -> Result<(), String> {
    state.with_trust(
        &app,
        |t| {
            follow_trust_edit(t, &path, &from, &to);
            Ok(())
        },
        true,
    )
}

/// See `pin_trust`: an empty workflow file in a trusted folder gets its first program in Vertex, or a pin that no
/// longer matches is dropped (`hash: null`).
#[tauri::command]
pub fn trust_pin<R: Runtime>(
    app: AppHandle<R>,
    state: tauri::State<'_, AppState>,
    folder: String,
    path: String,
    hash: Option<String>,
) -> Result<(), String> {
    state.with_trust(&app, |t| pin_trust(t, &folder, &path, hash), true)
}

/// A workspace's overrides, `{}` when it has none. Always read from disk: the file travels with the folder.
#[tauri::command]
pub fn workspace_settings_get<R: Runtime>(
    app: AppHandle<R>,
    state: tauri::State<'_, AppState>,
    root: String,
) -> Result<Value, String> {
    let mut cache = state.workspace.lock().map_err(|e| e.to_string())?;
    let settings = workspace_settings(&root).inspect_err(|_| {
        // A repaired file must reach this new reader even when it matches another window's last read.
        cache.remove(&root);
    })?;
    cache.insert(root, settings.clone());
    drop(cache);
    state.retry_grants(&app);
    Ok(settings)
}

/// Applies `[path, value]` pairs (`null` removes) to the file as it is on disk, then broadcasts it.
#[tauri::command]
pub fn workspace_settings_update<R: Runtime>(
    app: AppHandle<R>,
    state: tauri::State<'_, AppState>,
    root: String,
    updates: Vec<(String, Value)>,
) -> Result<(), String> {
    let file = workspace_settings_file(&root)?;
    let mut cache = state.workspace.lock().map_err(|e| e.to_string())?;
    let settings = update_workspace_settings(&file, updates)?;
    cache.insert(root.clone(), settings);
    drop(cache);
    workspace_changed(&app, &root)
}

/// The workspace's watcher saw the file change (an external edit, git, sync): re-reads it and broadcasts it when
/// it differs from what Rust last read or wrote.
#[tauri::command]
pub fn workspace_settings_reload<R: Runtime>(
    app: AppHandle<R>,
    state: tauri::State<'_, AppState>,
    root: String,
) -> Result<(), String> {
    let mut cache = state.workspace.lock().map_err(|e| e.to_string())?;
    let settings = workspace_settings(&root)?;
    if cache.get(&root) == Some(&settings) {
        return Ok(());
    }
    cache.insert(root.clone(), settings);
    drop(cache);
    workspace_changed(&app, &root)
}

/// Returns and clears every path the OS asked us to open (file associations, second launches).
#[tauri::command]
pub fn take_open_requests(state: tauri::State<'_, AppState>) -> Vec<String> {
    state
        .open_queue
        .lock()
        .map(|mut q| q.drain(..).collect())
        .unwrap_or_default()
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    fn with_store(test: impl FnOnce(&Path)) {
        let dir = std::env::temp_dir().join(format!("vertex-state-{}", uuid::Uuid::new_v4()));
        std::fs::create_dir(&dir).unwrap();
        test(&dir);
        std::fs::remove_dir_all(dir).unwrap();
    }

    fn appearance_base(file: &Path, root: Option<&str>, trusted: bool) -> String {
        let AppearanceResult::Captured(base) = appearance_store(file, root, trusted, None, |_| Ok(())).unwrap()
        else { panic!("capture wrote the settings") };
        base
    }

    fn edit(base: &str, updates: &[(&str, Value)]) -> Option<AppearanceEdit> {
        Some(AppearanceEdit {
            base: base.into(),
            updates: updates.iter().map(|(key, value)| (key.to_string(), value.clone())).collect(),
        })
    }

    #[test]
    fn appearance_user_compares_raw_fields_and_merges_other_edits_once() {
        with_store(|dir| {
            let file = dir.join(SETTINGS_FILE);
            let mut stored = json!({"legacy": 1, "settings": {"themeConfig": {"roundedRadius": 0.0}, "plugins": {"enabled": {"graph": false}}}});
            write_atomic(&file, &stored).unwrap();
            let base = appearance_base(&file, None, false);
            stored["settings"]["language"] = json!("zh-CN");
            write_atomic(&file, &stored).unwrap();
            let change = || edit(&base, &[("themeConfig.primaryColor", json!("red")), ("advancedThemeConfig.preset", json!("{}"))]);
            let AppearanceResult::Saved(saved) = appearance_store(&file, None, false, change(), |_| Ok(())).unwrap()
            else { panic!("not saved") };
            stored["settings"]["themeConfig"]["primaryColor"] = json!("red");
            stored["settings"]["advancedThemeConfig"] = json!({"preset": "{}"});
            assert_eq!(saved, stored["settings"]);
            assert_eq!(read_json(&file).unwrap().unwrap(), stored);
            let stale = edit(&base, &[("themeConfig", Value::Null)]);
            assert!(matches!(appearance_store(&file, None, false, stale, |_| Ok(())), Err(e) if e == APPEARANCE_CONFLICT));
            assert_eq!(read_json(&file).unwrap().unwrap(), stored);
        });
    }

    #[test]
    fn appearance_workspace_rejects_stale_user_local_or_trust_and_never_copies_user_data() {
        with_store(|dir| {
            let file = dir.join(SETTINGS_FILE);
            let root = Some(dir.to_str().unwrap());
            let local = workspace_settings_file(root.unwrap()).unwrap();
            let mut stored = json!({"settings": {"advancedThemeConfig": {"customCss": "private"}}});
            write_atomic(&file, &stored).unwrap();
            let base = appearance_base(&file, root, true);
            let save = |base, trusted| appearance_store(&file, root, trusted, edit(base, &[
                ("themeConfig.roundedRadius", json!(0)), ("advancedThemeConfig.preset", Value::Null)
            ]), |_| Ok(()));
            assert!(matches!(save(&base, false), Err(e) if e == APPEARANCE_CONFLICT));
            stored["settings"]["themeConfig"] = json!({"primaryColor": "indigo"});
            write_atomic(&file, &stored).unwrap();
            assert!(matches!(save(&base, true), Err(e) if e == APPEARANCE_CONFLICT));
            assert!(!local.exists());
            let base = appearance_base(&file, root, true);
            update_workspace_settings(&local, vec![("advancedThemeConfig.preset".into(), json!("changed"))]).unwrap();
            assert!(matches!(save(&base, true), Err(e) if e == APPEARANCE_CONFLICT));
            assert_eq!(read_object(&local).unwrap()["advancedThemeConfig"]["preset"], "changed");
            let base = appearance_base(&file, root, false);
            update_workspace_settings(&local, vec![("fileConfig.updateLinks".into(), json!("ask"))]).unwrap();
            save(&base, false).unwrap();
            assert_eq!(read_object(&local).unwrap(), json!({"fileConfig":{"updateLinks":"ask"}, "themeConfig":{"roundedRadius":0}}));
            assert_eq!(read_json(&file).unwrap().unwrap(), stored);
        });
    }

    #[test]
    fn appearance_refused_or_locked_edits_leave_both_stores_intact() {
        with_store(|dir| {
            let file = dir.join(SETTINGS_FILE);
            let root = Some(dir.to_str().unwrap());
            let local = workspace_settings_file(root.unwrap()).unwrap();
            let stored = json!({"settings": {"language": "en"}});
            write_atomic(&file, &stored).unwrap();
            let before = update_workspace_settings(&local, vec![("themeConfig.roundedRadius".into(), json!(0))]).unwrap();
            let base = appearance_base(&file, root, false);
            for key in ["plugins.enabled", "themeConfigX", "themeConfig..color", "advancedThemeConfig", "advancedThemeConfig.customCss"] {
                let updates = edit(&base, &[("themeConfig", Value::Null), (key, json!("value"))]);
                assert!(appearance_store(&file, root, false, updates, |_| Ok(())).is_err());
            }
            let change = |base| edit(base, &[("themeConfig.primaryColor", json!("red"))]);
            let user = appearance_base(&file, None, false);
            assert!(appearance_store(&file, None, false, change(&user), |_| Err("program refused".into())).is_err());
            for (path, scope, snapshot) in [(&local, root, &base), (&file, None, &user)] {
                let lock = File::open(path).unwrap();
                lock.try_lock_shared().unwrap();
                assert!(appearance_store(&file, scope, false, change(snapshot), |_| Ok(())).is_err());
            }
            assert_eq!(read_object(&local).unwrap(), before);
            assert_eq!(read_json(&file).unwrap().unwrap(), stored);
        });
    }

    #[cfg(unix)]
    #[test]
    fn appearance_workspace_cannot_follow_a_linked_settings_folder() {
        with_store(|dir| {
            let file = dir.join(SETTINGS_FILE);
            write_atomic(&file, &json!({"settings": {}})).unwrap();
            std::os::unix::fs::symlink(dir, dir.join(".vertex")).unwrap();
            assert!(appearance_store(&file, dir.to_str(), true, None, |_| Ok(())).is_err());
        });
    }

    #[test]
    fn only_missing_stores_get_first_run_defaults() {
        with_store(|dir| {
            let settings = dir.join(SETTINGS_FILE);
            let sessions = dir.join(SESSIONS_FILE);
            let trust = dir.join(TRUST_FILE);
            assert_eq!(load_settings(&settings).unwrap(), Value::Null);
            assert!(load_sessions(&sessions).unwrap().is_empty());
            assert_eq!(load_trust(&trust).unwrap(), json!({"folders": {}, "files": {}}));
            assert_eq!(workspace_settings(dir.to_str().unwrap()).unwrap(), json!({}));

            for text in ["{", "null", "[]", "{}", r#"{"settings":null,"data":{"openedSessions":{}},"folders":[],"files":{}}"#] {
                for path in [&settings, &sessions, &trust] {
                    std::fs::write(path, text).unwrap();
                }
                assert!(load_settings(&settings).is_err());
                assert!(load_sessions(&sessions).is_err());
                assert!(load_trust(&trust).is_err());
                assert_eq!(std::fs::read_to_string(&trust).unwrap(), text);
            }
        });
    }

    #[test]
    fn locked_settings_retry_without_losing_the_trust_migration() {
        with_store(|dir| {
            let settings = dir.join(SETTINGS_FILE);
            let trust = dir.join(TRUST_FILE);
            let old = json!({"workflowConfig": {"trustedWorkspaces": {"/notes": {"trustedAt": "t"}}}});
            write_atomic(&settings, &json!({"settings": old})).unwrap();
            let lock = File::open(&settings).unwrap();
            lock.try_lock().unwrap();
            let mut cached = None;
            assert!(loaded(&mut cached, || load_settings(&settings)).unwrap_err().contains("locked"));
            assert!(cached.is_none());
            assert!(load_trust(&trust).is_err());
            assert!(!trust.exists());
            drop(lock);

            assert_eq!(*loaded(&mut cached, || load_settings(&settings)).unwrap(), old);
            let migrated = load_trust(&trust).unwrap();
            assert!(folder_trusted(&migrated, "/notes/sub"));
            let lock = File::open(&trust).unwrap();
            lock.try_lock().unwrap();
            assert!(load_trust(&trust).is_err());
            drop(lock);
            assert_eq!(load_trust(&trust).unwrap(), migrated);
            std::fs::write(&trust, "{").unwrap();
            assert!(load_trust(&trust).is_err());
            assert_eq!(std::fs::read_to_string(&trust).unwrap(), "{");
        });
    }

    #[test]
    fn failed_session_save_never_leaks_into_the_next_edit() {
        with_store(|dir| {
            let path = dir.join(SESSIONS_FILE);
            let mut sessions = load_sessions(&path).unwrap();
            let session = json!({"uuid":"one", "sessionType":"workspace", "rootFileOrFolderAbsolutePath":"/notes"});
            update_sessions(&path, &mut sessions, |list| upsert_session(list, session)).unwrap();
            let lock = File::open(&path).unwrap();
            lock.try_lock_shared().unwrap();
            assert!(update_sessions(&path, &mut sessions, |list| {
                upsert_session(list, json!({"uuid":"one", "pinned":true}))
            }).is_err());
            drop(lock);

            update_sessions(&path, &mut sessions, |list| Ok(mark_session_window(list, "one", true, 42))).unwrap();
            let restored = load_sessions(&path).unwrap();
            assert!(!flag(&restored[0], "pinned"));
            assert!(flag(&restored[0], "reopen"));
            assert_eq!(last_opened(&restored[0]), 42);
        });
    }

    #[test]
    fn failed_write_never_publishes_a_pin_and_can_be_retried() {
        with_store(|dir| {
            let file = dir.join(TRUST_FILE);
            let mut current = load_trust(&file).unwrap();
            let mut next = current.clone();
            next["folders"]["/notes"] = json!({"trustedAt": "t", "files": {"/notes/.vertex/plugins/graph": "hash"}});
            let lock = File::open(&file).unwrap();
            lock.try_lock_shared().unwrap();
            let save = |value: &Value| write_atomic(&file, value);
            assert!(commit(&mut current, next.clone(), save).is_err());
            drop(lock);
            assert_eq!(plugin_pin(&current, "/notes", "graph"), None);
            assert_eq!(load_trust(&file).unwrap(), current);

            // A directory at the destination refuses replacement even when temp-file creation succeeds.
            std::fs::remove_file(&file).unwrap();
            std::fs::create_dir(&file).unwrap();
            assert!(commit(&mut current, next.clone(), save).is_err());
            assert!(!folder_trusted(&current, "/notes"));
            assert_eq!(std::fs::read_dir(dir).unwrap().count(), 1);
            std::fs::remove_dir(&file).unwrap();

            commit(&mut current, next, save).unwrap();
            assert_eq!(plugin_pin(&current, "/notes", "graph").as_deref(), Some("hash"));
            assert_eq!(load_trust(&file).unwrap(), current);
        });
    }

    #[test]
    fn a_workspace_edit_requires_a_readable_object_and_preserves_other_overrides_on_retry() {
        with_store(|dir| {
            let file = workspace_settings_file(dir.to_str().unwrap()).unwrap();
            let update = || update_workspace_settings(&file, vec![("themeConfig.primaryColor".into(), json!("red"))]);
            std::fs::create_dir(file.parent().unwrap()).unwrap();
            for text in ["{", "null", "[]"] {
                std::fs::write(&file, text).unwrap();
                assert!(update().is_err());
                assert_eq!(std::fs::read_to_string(&file).unwrap(), text);
            }
            let local = json!({"plugins": {"enabled": {"graph": false}}});
            write_atomic(&file, &local).unwrap();
            let lock = File::open(&file).unwrap();
            lock.try_lock().unwrap();
            assert!(update().is_err());
            drop(lock);
            assert_eq!(read_object(&file).unwrap(), local);
            let saved = update().unwrap();
            assert_eq!(saved["plugins"], local["plugins"]);
            assert_eq!(saved["themeConfig"]["primaryColor"], "red");
            assert_eq!(read_object(&file).unwrap(), saved);
        });
    }

    #[test]
    fn open_queue_keeps_every_path_in_order_and_drains_once() {
        let state = AppState::default();
        state
            .open_queue
            .lock()
            .unwrap()
            .extend(["/a.md".to_string(), "/b.md".to_string()]);
        let first: Vec<String> = state.open_queue.lock().unwrap().drain(..).collect();
        assert_eq!(first, ["/a.md", "/b.md"]);
        assert!(state.open_queue.lock().unwrap().is_empty());
    }

    #[test]
    fn sanitize_drops_invalid_and_duplicates() {
        let out = sanitize_sessions(vec![
            json!({"uuid": "a", "sessionType": "workspace", "rootFileOrFolderAbsolutePath": "/v"}),
            json!({"uuid": "b", "sessionType": "workspace", "rootFileOrFolderAbsolutePath": "/v"}),
            json!({"uuid": "c", "sessionType": "singlespace", "rootFileOrFolderAbsolutePath": "/v"}),
            json!({"uuid": "", "sessionType": "workspace", "rootFileOrFolderAbsolutePath": "/w"}),
            json!({"uuid": "d", "sessionType": "workspace"}),
        ]);
        let ids: Vec<_> = out.iter().map(|s| s["uuid"].as_str().unwrap()).collect();
        assert_eq!(ids, ["a", "c"]);
    }

    #[test]
    fn upsert_merges_top_level_and_replaces_nested() {
        let mut list = vec![
            json!({"uuid": "a", "sessionType": "workspace", "context": {"openedAbsoluteFilePaths": ["/x"], "openedAbsoluteFolderPaths": ["/f"]}}),
        ];
        let merged = upsert_session(
            &mut list,
            json!({"uuid": "a", "context": {"openedAbsoluteFilePaths": []}}),
        )
        .unwrap();
        assert_eq!(merged["sessionType"], "workspace");
        assert_eq!(merged["context"], json!({"openedAbsoluteFilePaths": []}));
        assert_eq!(list.len(), 1);
    }

    #[test]
    fn upsert_inserts_new_and_rejects_missing_uuid() {
        let mut list = vec![];
        upsert_session(&mut list, json!({"uuid": "n"})).unwrap();
        assert_eq!(list.len(), 1);
        assert!(upsert_session(&mut list, json!({"x": 1})).is_err());
    }

    #[test]
    fn upsert_ignores_the_webviews_open_flags() {
        let mut list = vec![json!({"uuid": "a", "open": true})];
        upsert_session(&mut list, json!({"uuid": "a", "open": false, "reopen": true, "pinned": true})).unwrap();
        assert_eq!(list[0], json!({"uuid": "a", "open": true, "pinned": true}));
        upsert_session(&mut list, json!({"uuid": "n", "open": true})).unwrap();
        assert_eq!(list[1]["open"], false);
    }

    #[test]
    fn sanitize_turns_open_into_reopen_and_migrates_old_entries() {
        let ws = |uuid: &str, extra: Value| {
            let mut s = json!({"uuid": uuid, "sessionType": "workspace", "rootFileOrFolderAbsolutePath": format!("/{uuid}")});
            s.as_object_mut().unwrap().extend(extra.as_object().unwrap().clone());
            s
        };
        let out = sanitize_sessions(vec![
            ws("old", json!({"lastUpdated": "2026-11-05T10:20:30.456Z", "trustedDeviceIds": []})),
            ws("quit", json!({"open": true, "lastOpened": 5})),
        ]);
        assert_eq!(out[0], ws("old", json!({"lastOpened": 1_793_874_030_456u64, "open": false, "reopen": false})));
        assert_eq!(out[1], ws("quit", json!({"lastOpened": 5, "open": false, "reopen": true})));
    }

    #[test]
    fn sanitize_caps_recents_but_keeps_reopened_and_pinned() {
        let mut list: Vec<Value> = (0..25)
            .map(|i| json!({"uuid": format!("f{i}"), "sessionType": "singlespace", "rootFileOrFolderAbsolutePath": format!("/f{i}.md"), "lastOpened": i}))
            .collect();
        list[0]["pinned"] = true.into();
        list[1]["open"] = true.into();
        let out = sanitize_sessions(list);
        let ids: Vec<_> = out.iter().map(|s| s["uuid"].as_str().unwrap()).collect();
        // Newest first: f24..f5 (20), then the old pinned and reopened ones.
        assert_eq!(ids.len(), 22);
        assert_eq!((ids[0], ids[19]), ("f24", "f5"));
        assert!(ids.contains(&"f0") && ids.contains(&"f1") && !ids.contains(&"f2"));
    }

    #[test]
    fn mark_session_window_sets_open_and_time() {
        let mut list = vec![json!({"uuid": "a", "open": false, "lastOpened": 1})];
        assert!(mark_session_window(&mut list, "a", true, 9));
        assert_eq!(list[0], json!({"uuid": "a", "open": true, "lastOpened": 9}));
        assert!(!mark_session_window(&mut list, "b", true, 9));
    }

    #[test]
    fn settings_from_before_ai_and_git_were_plugins_are_read_at_their_new_places() {
        let mut old = json!({"language": "en", "aiConfig": {"providers": [{"id": "a"}]}, "gitConfig": {"path": "/opt/git"}});
        move_legacy(&mut old).unwrap();
        assert_eq!(old, json!({"language": "en", "plugins": {"config": {"ai": {"providers": [{"id": "a"}]}, "git": {"path": "/opt/git"}}}}));
        let mut both = json!({"gitConfig": {"path": "/old"}, "plugins": {"config": {"git": {"path": "/new"}}}});
        move_legacy(&mut both).unwrap();
        assert_eq!(both, json!({"plugins": {"config": {"git": {"path": "/new"}}}}));
    }

    #[test]
    fn the_first_settings_from_before_1_0_are_kept_as_they_were() {
        with_store(|dir| {
            let (settings, copy) = (dir.join(SETTINGS_FILE), dir.join(OLD_SETTINGS_FILE));
            write_atomic(&settings, &json!({"settings": {"language": "en", "plugins": {}}})).unwrap();
            load_settings(&settings).unwrap();
            assert!(!copy.exists());

            let old = json!({"settings": {"language": "en", "gitConfig": {"path": "/opt/git"}}});
            write_atomic(&settings, &old).unwrap();
            load_settings(&settings).unwrap();
            assert_eq!(read_json(&copy).unwrap(), Some(old.clone()));

            // Back on the old version, which wrote its defaults, and updated again.
            write_atomic(&settings, &json!({"settings": {"language": "en", "gitConfig": {"path": ""}}})).unwrap();
            load_settings(&settings).unwrap();
            assert_eq!(read_json(&copy).unwrap(), Some(old));

            // Failing to keep a copy is no reason not to start.
            #[cfg(unix)]
            {
                std::fs::remove_file(&copy).unwrap();
                std::os::unix::fs::symlink(dir.join("nowhere"), &copy).unwrap();
                assert_eq!(load_settings(&settings).unwrap(), json!({"language": "en", "plugins": {"config": {"git": {"path": ""}}}}));
            }
        });
    }

    #[test]
    fn migrate_trust_keeps_workspaces_as_nested_folders_and_drops_programs() {
        let settings = json!({"workflowConfig": {
            "trustedPrograms": {"ab": {"name": "x", "trustedAt": "t0"}},
            "trustedWorkspaces": {"/v": {"trustedAt": "t1"}, "/bad": {}},
        }});
        assert_eq!(
            migrate_trust(&settings),
            json!({"folders": {"/v": {"trustedAt": "t1", "nested": true}}, "files": {}})
        );
        assert_eq!(migrate_trust(&Value::Null), json!({"folders": {}, "files": {}}));
    }

    #[test]
    fn set_trust_entry_adds_and_removes_one_entry() {
        let dir = if cfg!(windows) { "C:/a" } else { "/a" };
        let file = format!("{dir}/x.workflow");
        let mut trust = json!({"folders": {(dir): {"trustedAt": "t"}}, "files": {}});
        set_trust_entry(&mut trust, "files", file.clone(), json!({"trustedAt": "t"})).unwrap();
        set_trust_entry(&mut trust, "folders", dir.into(), Value::Null).unwrap();
        assert_eq!(trust, json!({"folders": {}, "files": {(file): {"trustedAt": "t"}}}));
        assert!(set_trust_entry(&mut trust, "programs", dir.into(), json!({})).is_err());
        assert!(set_trust_entry(&mut trust, "files", "a/x".into(), json!({})).is_err());
    }

    #[test]
    fn move_trust_paths_moves_the_entry_and_everything_under_it_only() {
        let mut trust = json!({
            "folders": {"/v/A": {"n": 1}, "/v/A/B": {"n": 2}, "/v/AB": {"n": 3}},
            "files": {"/v/A/x.workflow": {"n": 4}},
        });
        move_trust_paths(&mut trust, "/v/A", "/v/C");
        assert_eq!(trust, json!({
            "folders": {"/v/C": {"n": 1}, "/v/C/B": {"n": 2}, "/v/AB": {"n": 3}},
            "files": {"/v/C/x.workflow": {"n": 4}},
        }));
    }

    #[test]
    fn follow_trust_edit_swaps_only_from_the_trusted_program() {
        let mut trust = json!({"files": {"/v/x.workflow": {"trustedAt": "t", "hash": "h1"}}});
        follow_trust_edit(&mut trust, "/v/x.workflow", "h0", "h9");
        assert_eq!(trust["files"]["/v/x.workflow"]["hash"], "h1");
        follow_trust_edit(&mut trust, "/v/x.workflow", "h1", "h2");
        assert_eq!(trust["files"]["/v/x.workflow"], json!({"trustedAt": "t", "hash": "h2"}));
        follow_trust_edit(&mut trust, "/v/missing.workflow", "h1", "h2");
        assert_eq!(trust["files"].as_object().unwrap().len(), 1);
    }

    #[test]
    fn set_setting_path_sets_removes_and_prunes_empty_objects() {
        let mut s = json!({});
        set_setting_path(&mut s, "themeConfig.primaryColor", json!("red")).unwrap();
        set_setting_path(&mut s, "viewConfig.fileTree.showFoldArrows", json!(true)).unwrap();
        assert_eq!(s, json!({"themeConfig": {"primaryColor": "red"}, "viewConfig": {"fileTree": {"showFoldArrows": true}}}));
        set_setting_path(&mut s, "viewConfig.fileTree.showFoldArrows", Value::Null).unwrap();
        set_setting_path(&mut s, "missing.key", Value::Null).unwrap();
        assert_eq!(s, json!({"themeConfig": {"primaryColor": "red"}}));
        assert!(set_setting_path(&mut s, "a..b", json!(1)).is_err());
    }

    #[test]
    fn folder_pins_follow_edits_and_moves_and_drop_when_moved_out() {
        let mut trust = json!({"folders": {"/v/A": {"trustedAt": "t", "nested": true, "files": {"/v/A/x.workflow": "h1"}}}, "files": {}});
        pin_trust(&mut trust, "/v/A", "/v/A/B/new.workflow", Some("n1".into())).unwrap();
        pin_trust(&mut trust, "/v/Other", "/v/Other/y.workflow", Some("h".into())).unwrap();
        assert!(pin_trust(&mut trust, "/v/A", "/v/AB/z.workflow", Some("h".into())).is_err());
        follow_trust_edit(&mut trust, "/v/A/x.workflow", "h0", "h9");
        follow_trust_edit(&mut trust, "/v/A/B/new.workflow", "n1", "n2");
        assert_eq!(trust["folders"]["/v/A"]["files"], json!({"/v/A/x.workflow": "h1", "/v/A/B/new.workflow": "n2"}));
        move_trust_paths(&mut trust, "/v/A/B", "/v/A/C");
        move_trust_paths(&mut trust, "/v/A/x.workflow", "/v/elsewhere.workflow");
        assert_eq!(trust["folders"], json!({"/v/A": {"trustedAt": "t", "nested": true, "files": {"/v/A/C/new.workflow": "n2"}}}));
        move_trust_paths(&mut trust, "/v/A", "/v/Z");
        assert_eq!(trust["folders"]["/v/Z"]["files"], json!({"/v/Z/C/new.workflow": "n2"}));
        pin_trust(&mut trust, "/v/Z", "/v/Z/C/new.workflow", None).unwrap();
        assert_eq!(trust["folders"]["/v/Z"]["files"], json!({}));
    }

    #[test]
    fn a_folder_is_trusted_by_its_own_record_or_a_nested_parent() {
        let trust = json!({"folders": {
            "/v/Flat": {"trustedAt": "t", "nested": false},
            "/v/Deep": {"trustedAt": "t", "nested": true},
            "/v/Broken": {"nested": true},
        }});
        assert!(folder_trusted(&trust, "/v/Flat"));
        assert!(folder_trusted(&trust, "/v/Flat/"));
        assert!(!folder_trusted(&trust, "/v/Flat/sub"));
        assert!(folder_trusted(&trust, "/v/Deep/a/b"));
        assert!(!folder_trusted(&trust, "/v/Broken/a"), "a record needs its trustedAt");
        assert!(!folder_trusted(&trust, "/v"));
        assert!(!folder_trusted(&json!({}), "/"));
    }

    #[test]
    fn a_workspace_plugin_is_accepted_by_a_pin_in_the_folder_trusting_its_workspace() {
        let parent = if cfg!(windows) { "C:/v/Parent" } else { "/v/Parent" };
        let mut trust = json!({"folders": {
            "/v/Own": {"trustedAt": "t", "nested": false, "files": {}},
            (parent): {"trustedAt": "t", "nested": true, "files": {}},
        }});
        assert_eq!(plugin_pin_path("/v/Own/", "graph"), "/v/Own/.vertex/plugins/graph");
        assert_eq!(plugin_pin(&trust, "/v/Own", "graph"), None, "not accepted yet");
        pin_trust(&mut trust, "/v/Own", &plugin_pin_path("/v/Own", "graph"), Some("h1".into())).unwrap();
        assert_eq!(plugin_pin(&trust, "/v/Own/", "graph").as_deref(), Some("h1"));
        assert_eq!(plugin_pin(&trust, "/v/Own", "other"), None);

        // A workspace under a folder trusted with its subfolders keeps its pins in that folder's record.
        let root = format!("{parent}/notes");
        assert_eq!(trusted_folder(&trust, &root).as_deref(), Some(parent));
        pin_trust(&mut trust, parent, &plugin_pin_path(&root, "graph"), Some("h2".into())).unwrap();
        assert_eq!(plugin_pin(&trust, &root, "graph").as_deref(), Some("h2"));

        // Revoking the folder drops what it accepted; a rename carries it.
        move_trust_paths(&mut trust, "/v/Own", "/v/Renamed");
        assert_eq!(plugin_pin(&trust, "/v/Renamed", "graph").as_deref(), Some("h1"));
        set_trust_entry(&mut trust, "folders", parent.into(), Value::Null).unwrap();
        assert_eq!(plugin_pin(&trust, &root, "graph"), None);
    }
}
