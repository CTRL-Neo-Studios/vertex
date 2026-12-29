//! Open and Save dialogs, shown from Rust (Window Permissions Plan, W4): `tauri-plugin-dialog`'s Rust API widens no
//! scope, so the pick joins the asking window's reach and file grant, and only its (open: read; save: write).

use crate::grants::{grant_files, Files};
use serde::Deserialize;
use tauri::{Manager, Runtime, Webview};
use tauri_plugin_dialog::{DialogExt, FileDialogBuilder};

#[derive(Deserialize)]
pub struct Filter {
    name: String,
    extensions: Vec<String>,
}

#[derive(Deserialize, Default)]
#[serde(rename_all = "camelCase", default)]
pub struct DialogOptions {
    title: Option<String>,
    default_path: Option<String>,
    filters: Vec<Filter>,
    /// Open: a folder rather than a file.
    directory: bool,
}

fn builder<R: Runtime>(webview: &Webview<R>, options: &DialogOptions) -> FileDialogBuilder<R> {
    let mut builder = webview.app_handle().dialog().file().set_parent(&webview.window());
    if let Some(title) = &options.title {
        builder = builder.set_title(title);
    }
    if let Some(path) = options.default_path.as_deref().map(std::path::Path::new) {
        // A folder to start in; a path also suggests its name; a bare name only that.
        builder = match (path.is_dir(), path.parent().filter(|_| path.is_absolute()), path.file_name()) {
            (true, _, _) => builder.set_directory(path),
            (false, Some(dir), Some(name)) => builder.set_directory(dir).set_file_name(name.to_string_lossy()),
            _ => builder.set_file_name(path.to_string_lossy()),
        };
    }
    for filter in &options.filters {
        let extensions: Vec<&str> = filter.extensions.iter().map(String::as_str).collect();
        builder = builder.add_filter(&filter.name, &extensions);
    }
    builder
}

fn pick<R: Runtime>(webview: &Webview<R>, picked: Option<tauri_plugin_dialog::FilePath>, files: Files) -> Result<Option<String>, String> {
    let Some(picked) = picked else { return Ok(None) };
    let path = picked.into_path().map_err(|e| e.to_string())?.to_string_lossy().into_owned();
    grant_files(webview.app_handle(), webview.label(), &path, files)?;
    Ok(Some(path))
}

/// A file or folder (`directory`) the user picks to open; `null` when cancelled. The window may read it.
#[tauri::command]
pub async fn dialog_open<R: Runtime>(webview: Webview<R>, options: DialogOptions) -> Result<Option<String>, String> {
    let builder = builder(&webview, &options);
    let picked = if options.directory { builder.blocking_pick_folder() } else { builder.blocking_pick_file() };
    pick(&webview, picked, Files::Read)
}

/// Where the user picks to save; `null` when cancelled. The window may write there (a file, or a folder it creates).
#[tauri::command]
pub async fn dialog_save<R: Runtime>(webview: Webview<R>, options: DialogOptions) -> Result<Option<String>, String> {
    let picked = builder(&webview, &options).blocking_save_file();
    pick(&webview, picked, Files::Write)
}

fn write_theme(path: &std::path::Path, design: &serde_json::Value) -> Result<(), String> {
    if path.is_symlink() || !path.extension().is_some_and(|ext| ext.eq_ignore_ascii_case("json")) {
        return Err("choose a .json file".into());
    }
    let fields = design.as_object().ok_or("expected a theme")?;
    if design["version"] != 1 || !design["name"].as_str().is_some_and(|name| !name.trim().is_empty())
        || fields.keys().any(|key| !matches!(key.as_str(), "version" | "name" | "fields" | "palette" | "type" | "surfaces" | "layout" | "editor" | "motion"))
    {
        return Err("expected a named v1 theme".into());
    }
    // Keep the exported document inside the same length limit as parsePreset, including for non-ASCII names.
    let json = serde_json::to_string(design).map_err(|e| e.to_string())?;
    if json.encode_utf16().count() > 32768 {
        return Err("theme exceeds the v1 length limit".into());
    }
    crate::state::write_bytes_atomic(path, json.as_bytes())
}

/// A single user-selected destination. Unlike dialog_save, this adds no filesystem or program-pick grant.
#[tauri::command]
pub(crate) async fn export_theme<R: Runtime>(webview: Webview<R>, title: String, design: serde_json::Value) -> Result<bool, String> {
    let picked = webview.app_handle().dialog().file()
        .set_parent(&webview.window())
        .set_title(title)
        .set_file_name("theme.json")
        .add_filter("JSON", &["json"])
        .blocking_save_file();
    let Some(picked) = picked else { return Ok(false) };
    write_theme(&picked.into_path().map_err(|e| e.to_string())?, &design)?;
    Ok(true)
}

#[test]
fn appearance_export_writes_only_a_named_design_to_the_selected_json() {
    use serde_json::json;
    let dir = std::env::temp_dir().join(format!("vertex-export-{}", uuid::Uuid::new_v4()));
    std::fs::create_dir(&dir).unwrap();
    let path = dir.join("chosen.json");
    let theme = json!({"version": 1, "name": "海", "palette": {"mode": "dark"}});
    assert!(write_theme(&dir.join("chosen.js"), &theme).is_err());
    write_theme(&path, &theme).unwrap();
    assert!(write_theme(&path, &json!({"version": 1, "name": "Private", "settings": {}})).is_err());
    assert!(write_theme(&path, &json!({"version": 1, "name": " ", "layout": {}})).is_err());
    assert!(write_theme(&path, &json!({"version": 1, "name": "x".repeat(32768)})).is_err());
    assert_eq!(std::fs::read_dir(&dir).unwrap().count(), 1);
    assert_eq!(serde_json::from_slice::<serde_json::Value>(&std::fs::read(&path).unwrap()).unwrap(), theme);
    std::fs::remove_dir_all(dir).unwrap();
}
