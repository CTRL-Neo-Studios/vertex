//! Host services every plugin gets, each named by the plugin's id: secrets in the OS keychain (account
//! `plugin:<id>:<name>`) and one JSON document per plugin, global in the app data dir or per workspace in
//! `<root>/.vertex/plugins-data/`.

use crate::api::{blocking, keychain_delete, keychain_get, keychain_set};
use crate::state::{workspace_root, write_atomic};
use serde::Serialize;
use serde_json::Value;
use sha2::{Digest, Sha256};
use std::path::{Path, PathBuf};
use std::sync::Mutex;
use tauri::{AppHandle, Emitter, Manager, Runtime};

const EVENT_PLUGIN_DATA_CHANGED: &str = "vertex://plugin-data-changed";
const PLUGINS_DATA: &str = "plugins-data";

/// `id` as a manifest names a plugin (`PLUGIN_ID` in `shared/plugin/manifest.ts`: `^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$`, at
/// most 50), so it can't reach outside its file or keychain namespace.
pub(crate) fn check_plugin(id: &str) -> Result<(), String> {
    let b = id.as_bytes();
    let ok = (1..=50).contains(&b.len())
        && b[0].is_ascii_lowercase()
        && b.iter().all(|c| c.is_ascii_lowercase() || c.is_ascii_digit() || *c == b'-')
        && b[b.len() - 1] != b'-'
        && !id.contains("--");
    ok.then_some(()).ok_or_else(|| format!("invalid plugin id {id:?}"))
}

fn secret_account(plugin: &str, name: &str) -> Result<String, String> {
    check_plugin(plugin)?;
    Ok(format!("plugin:{plugin}:{name}"))
}

/// A plugin's secret, `None` when it has none by that name.
#[tauri::command]
pub async fn secret_get(plugin: String, name: String) -> Result<Option<String>, String> {
    let account = secret_account(&plugin, &name)?;
    blocking(move || keychain_get(&account)).await
}

#[tauri::command]
pub async fn secret_set(plugin: String, name: String, value: String) -> Result<(), String> {
    let account = secret_account(&plugin, &name)?;
    blocking(move || keychain_set(&account, &value)).await
}

/// A missing secret is fine.
#[tauri::command]
pub async fn secret_delete(plugin: String, name: String) -> Result<(), String> {
    let account = secret_account(&plugin, &name)?;
    blocking(move || keychain_delete(&account)).await
}

/// `<app data>/plugins-data/<plugin>.json`, or with `root` (a workspace folder) `<root>/.vertex/plugins-data/<plugin>.json`.
fn data_file<R: Runtime>(app: &AppHandle<R>, plugin: &str, root: Option<&str>) -> Result<PathBuf, String> {
    check_plugin(plugin)?;
    let dir = match root {
        Some(root) => workspace_root(root)?.join(".vertex"),
        None => app.path().app_data_dir().map_err(|e| e.to_string())?,
    };
    let folder = dir.join(PLUGINS_DATA);
    let path = folder.join(format!("{plugin}.json"));
    // Checking the IPC root alone would let a workspace redirect a record outside it.
    if dir.is_symlink() || folder.is_symlink() || path.is_symlink() {
        return Err("a plugin document cannot be a symbolic link or live under one".into());
    }
    Ok(path)
}

#[derive(Serialize)]
pub struct Snapshot {
    value: Value,
    revision: String,
}

/// Content revisions leave portable JSON untouched and notice replacements made outside this process too.
fn snapshot(path: &Path) -> Result<Snapshot, String> {
    let Some(bytes) = crate::state::read_bytes(path)? else {
        return Ok(Snapshot { value: Value::Null, revision: "absent".into() });
    };
    let value = serde_json::from_slice(&bytes).map_err(|e| format!("{path:?}: {e}"))?;
    Ok(Snapshot { value, revision: format!("{:x}", Sha256::digest(&bytes)) })
}

/// Compare and replace under one authority across all webviews. Readers see the old or the new complete file.
fn commit(path: &Path, value: &Value, expected: Option<&str>) -> Result<bool, String> {
    static WRITER: Mutex<()> = Mutex::new(());
    let _guard = WRITER.lock().map_err(|e| e.to_string())?;
    let current = snapshot(path)?;
    if expected.is_some_and(|revision| revision != current.revision) {
        return Ok(false);
    }
    std::fs::create_dir_all(path.parent().unwrap()).map_err(|e| e.to_string())?;
    write_atomic(path, value)?;
    Ok(true)
}

#[tauri::command]
pub async fn data_get<R: Runtime>(app: AppHandle<R>, plugin: String, root: Option<String>) -> Result<Snapshot, String> {
    blocking(move || snapshot(&data_file(&app, &plugin, root.as_deref())?)).await
}

/// `false` only for a stale revision. Never report a committed write as failed because notification failed.
#[tauri::command]
pub async fn data_set<R: Runtime>(
    app: AppHandle<R>, plugin: String, root: Option<String>, value: Value, expected: Option<String>,
) -> Result<bool, String> {
    let path = data_file(&app, &plugin, root.as_deref())?;
    let written = blocking(move || commit(&path, &value, expected.as_deref())).await?;
    if written {
        let result = match root {
            Some(root) => crate::state::notify_workspace(&app, &root, EVENT_PLUGIN_DATA_CHANGED, &plugin),
            None => app.emit(EVENT_PLUGIN_DATA_CHANGED, &plugin),
        };
        if let Err(error) = result {
            eprintln!("[plugin data] notification failed: {error}");
        }
    }
    Ok(written)
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn one_winner_for_the_same_revision_and_retry_preserves_both_edits() {
        let dir = std::env::temp_dir().join(format!("vertex-store-{}", uuid::Uuid::new_v4()));
        let file = dir.join("navigator.json");
        let before = snapshot(&file).unwrap().revision;
        std::thread::scope(|scope| {
            let a = scope.spawn(|| commit(&file, &json!({"a": 1}), Some(&before)).unwrap());
            let b = scope.spawn(|| commit(&file, &json!({"b": 2}), Some(&before)).unwrap());
            assert_ne!(a.join().unwrap(), b.join().unwrap());
        });
        let current = snapshot(&file).unwrap();
        let mut next = current.value;
        if next.get("a").is_none() { next["a"] = json!(1) } else { next["b"] = json!(2) }
        assert!(commit(&file, &next, Some(&current.revision)).unwrap());
        assert_eq!(snapshot(&file).unwrap().value, json!({"a": 1, "b": 2}));
        std::fs::write(&file, b"{}").unwrap();
        assert!(!commit(&file, &next, Some(&current.revision)).unwrap());
        assert_eq!(snapshot(&file).unwrap().value, json!({}));
        std::fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn unreadable_or_locked_is_not_an_empty_document_and_recovers_in_place() {
        let dir = std::env::temp_dir().join(format!("vertex-store-{}", uuid::Uuid::new_v4()));
        std::fs::create_dir(&dir).unwrap();
        let file = dir.join("tasks.json");
        std::fs::write(&file, b"{").unwrap();
        assert!(snapshot(&file).is_err());
        assert!(commit(&file, &json!({}), None).is_err());
        assert_eq!(std::fs::read(&file).unwrap(), b"{");
        std::fs::write(&file, b"{\"kept\":true}").unwrap();
        let lock = std::fs::File::open(&file).unwrap();
        lock.try_lock().unwrap();
        assert!(snapshot(&file).is_err());
        assert!(commit(&file, &json!({}), None).is_err());
        drop(lock);
        let recovered = snapshot(&file).unwrap();
        assert_eq!(recovered.value, json!({"kept": true}));
        assert!(commit(&file, &json!({"kept": true, "new": 1}), Some(&recovered.revision)).unwrap());
        std::fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn plugin_ids_follow_the_manifest_rule() {
        for ok in ["a", "git", "vertex-ai", "x1", &"a".repeat(50)] {
            assert!(check_plugin(ok).is_ok(), "{ok}");
        }
        for bad in ["", "-a", "a-", "1a", "a--b", "A", "a_b", "a.b", "../a", "a:b", "a/b", &"a".repeat(51)] {
            assert!(check_plugin(bad).is_err(), "{bad}");
        }
    }
}
