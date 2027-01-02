//! Open and Save dialogs, shown from Rust (Window Permissions Plan, W4): `tauri-plugin-dialog`'s Rust API widens no
//! scope, so the pick joins the asking window's reach and file grant, and only its (open: read; save: write).

use crate::grants::{grant_files, Files};
use crate::themes::{self, StagedTheme};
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

fn theme_path(path: &std::path::Path) -> Result<(), String> {
    if !path.is_absolute() || path.components().any(|c| c == std::path::Component::ParentDir)
        || !path.extension().is_some_and(|ext| ext.eq_ignore_ascii_case("json"))
        || path.symlink_metadata().is_ok_and(|m| !m.is_file())
    {
        return Err("choose a regular .json file".into());
    }
    Ok(())
}

fn write_theme(path: &std::path::Path, design: &serde_json::Value) -> Result<(), String> {
    theme_path(path)?;
    crate::state::write_bytes_atomic(path, themes::export_json(design)?.as_bytes())
}

fn read_theme(path: &std::path::Path) -> Result<StagedTheme, String> {
    use std::io::Read;
    theme_path(path)?;
    let file = std::fs::File::open(path).map_err(|e| e.to_string())?;
    let mut text = String::new();
    file.take(themes::MAX_BYTES as u64 + 1).read_to_string(&mut text).map_err(|e| e.to_string())?;
    if text.len() > themes::MAX_BYTES {
        return Err("theme exceeds 64 KiB".into());
    }
    Ok(StagedTheme { text, source: None })
}

/// No path argument, no path returned, no grant. Only a user-supplied URL can start a download.
#[tauri::command]
pub(crate) async fn stage_theme<R: Runtime>(webview: Webview<R>, title: String, source: Option<String>) -> Result<Option<StagedTheme>, String> {
    if let Some(source) = source {
        return themes::download(&source).await.map(Some);
    }
    let picked = webview.app_handle().dialog().file()
        .set_parent(&webview.window())
        .set_title(title)
        .add_filter("JSON", &["json"])
        .blocking_pick_file();
    let Some(picked) = picked else { return Ok(None) };
    read_theme(&picked.into_path().map_err(|e| e.to_string())?).map(Some)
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
fn theme_export_and_staging_use_only_the_selected_json() {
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

    let package = json!({
        "format": "vertex-theme", "packageVersion": 1, "themeApi": 1,
        "id": "night-sky", "author": "A Person", "version": "1.2.3", "design": theme,
        "snippets": [{"name": "Title", "css": "[data-part=\"tab-title\"]{font-style:italic}"}],
        "assets": [{"name": "badge", "rows": vec![".#......"; 8]}]
    });
    write_theme(&path, &package).unwrap();
    for (key, value) in [
        ("source", json!("https://other.invalid/theme.json")),
        ("design", json!({"version": 1, "name": "Sky", "settings": {}})),
        ("design", json!({"version": 1, "name": "Sky", "type": {"font": "海".repeat(22000)}})),
        ("assets", json!([{"name": "../font", "rows": vec![".#......"; 8]}])),
        ("snippets", json!([{"name": "Title", "css": "x".repeat(2049)}])),
        ("version", json!("1.01.1")),
    ] {
        let mut invalid = package.clone();
        invalid[key] = value;
        assert!(write_theme(&path, &invalid).is_err(), "{key}");
    }
    let staged = read_theme(&path).unwrap();
    assert!(staged.source.is_none());
    assert_eq!(serde_json::from_str::<serde_json::Value>(&staged.text).unwrap(), package);
    assert!(read_theme(&dir.join("..").join(dir.file_name().unwrap()).join("chosen.json")).is_err());
    std::fs::copy(&path, dir.join("other.txt")).unwrap();
    assert!(read_theme(&dir.join("other.txt")).is_err());
    #[cfg(unix)]
    {
        let link = dir.join("alias.json");
        std::os::unix::fs::symlink(&path, &link).unwrap();
        assert!(read_theme(&link).is_err());
        assert!(write_theme(&link, &theme).is_err());
    }
    std::fs::write(&path, [0xff]).unwrap();
    assert!(read_theme(&path).is_err());
    std::fs::write(&path, vec![b'x'; themes::MAX_BYTES]).unwrap();
    assert_eq!(read_theme(&path).unwrap().text.len(), themes::MAX_BYTES);
    std::fs::write(&path, vec![b'x'; themes::MAX_BYTES + 1]).unwrap();
    assert!(read_theme(&path).is_err());
    std::fs::remove_dir_all(dir).unwrap();
}
