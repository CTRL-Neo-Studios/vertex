//! Settings stages one opaque UTF-8 document. Only the typed source chooses a network destination;
//! the shared package parser validates the design and portable CSS before anything is previewed.

use crate::sources::{self, Pick, Source};
use reqwest::{Client, StatusCode, Url};
use serde_json::Value;
use std::sync::LazyLock;
use std::time::Duration;

pub(crate) const MAX_BYTES: usize = 65536;

#[derive(serde::Serialize)]
pub(crate) struct StagedTheme {
    pub text: String,
    pub source: Option<String>,
}

fn label(value: &Value) -> bool {
    static LABEL: LazyLock<regex::Regex> = LazyLock::new(|| regex::Regex::new(r"^[\p{L}\p{M}\p{N} ._'’()+&,\-]+$").unwrap());
    value.as_str().is_some_and(|s| s.encode_utf16().count() <= 80 && LABEL.is_match(s) && !s.contains("..") && s.contains(char::is_alphanumeric))
}

fn snippet(s: &Value) -> bool {
    s.as_object().is_some_and(|o| o.len() == 2) && label(&s["name"])
        && s["css"].as_str().is_some_and(|css| !css.is_empty() && css.encode_utf16().count() <= 2048)
}

fn badge(asset: &Value) -> bool {
    let Some(rows) = asset["rows"].as_array() else { return false };
    asset.as_object().is_some_and(|o| o.len() == 2) && asset["name"] == "badge"
        && rows.len() == 8 && rows.iter().all(|row| {
            row.as_str().is_some_and(|s| s.len() == 8 && s.bytes().all(|b| matches!(b, b'.' | b'#')))
        })
}

// Bound what the one-shot writer can emit without implementing a second CSS or preset parser.
fn package_shape(value: &Value) -> bool {
    static ID: LazyLock<regex::Regex> = LazyLock::new(|| regex::Regex::new(r"^[a-z0-9]+(-[a-z0-9]+)*$").unwrap());
    static VERSION: LazyLock<regex::Regex> = LazyLock::new(|| regex::Regex::new(r"^(0|[1-9][0-9]{0,8})(\.(0|[1-9][0-9]{0,8})){2}$").unwrap());
    value["format"] == "vertex-theme" && value["packageVersion"] == 1 && value["themeApi"] == 1
        && value.as_object().is_some_and(|fields| fields.keys().all(|k| matches!(k.as_str(),
            "format" | "packageVersion" | "themeApi" | "id" | "author" | "version" | "design" | "snippets" | "assets")))
        && value["id"].as_str().is_some_and(|id| id.len() <= 64 && ID.is_match(id))
        && value["version"].as_str().is_some_and(|version| VERSION.is_match(version))
        && label(&value["author"]) && value["author"].as_str().is_some_and(|s| s.contains(char::is_alphabetic))
        && label(&value["design"]["name"])
        && value.get("snippets").is_none_or(|v| v.as_array().is_some_and(|a| a.len() <= 8 && a.iter().all(snippet)))
        && value.get("assets").is_none_or(|v| v.as_array().is_some_and(|a| a.len() <= 1 && a.iter().all(badge)))
}

pub(crate) fn export_json(value: &Value) -> Result<String, String> {
    let package = value.get("format").is_some();
    if package && !package_shape(value) {
        return Err("expected a v1 theme package".into());
    }
    let design = if package { &value["design"] } else { value };
    let fields = design.as_object().ok_or("expected a theme")?;
    if design["version"] != 1 || !design["name"].as_str().is_some_and(|s| !s.trim().is_empty() && s.encode_utf16().count() <= 80)
        || !fields.iter().all(|(k, v)| match k.as_str() {
            "version" | "name" => true,
            "fields" => v.as_array().is_some_and(|a| a.len() <= 4),
            "palette" | "type" | "surfaces" | "layout" | "editor" | "motion" => v.is_object(),
            _ => false,
        })
    {
        return Err("expected a named v1 theme".into());
    }
    let json = serde_json::to_string(design).map_err(|e| e.to_string())?;
    if json.encode_utf16().count() > 32768 {
        return Err("theme exceeds the v1 length limit".into());
    }
    if !package {
        return Ok(json);
    }
    let json = serde_json::to_string(value).map_err(|e| e.to_string())?;
    if json.len() > MAX_BYTES {
        return Err("theme exceeds 64 KiB".into());
    }
    Ok(json)
}

fn safe_tag(tag: &str) -> bool {
    !matches!(tag, "" | "." | "..") && tag.len() <= 128
        && tag.bytes().all(|b| b.is_ascii_alphanumeric() || matches!(b, b'-' | b'.' | b'_' | b'+'))
}

/// Check before URL parsing: it normalizes away dot segments, including encoded ones.
fn source(link: &str) -> Result<(String, Option<String>), String> {
    let invalid = "expected a public .json, repository or release URL";
    let link = link.trim();
    let (scheme, rest) = link.split_once("://").ok_or(invalid)?;
    if !scheme.eq_ignore_ascii_case("https") && !scheme.eq_ignore_ascii_case("http") {
        return Err(invalid.into());
    }
    let (authority, path) = rest.split_once('/').ok_or(invalid)?;
    if link.len() > 2048 || authority.is_empty() || authority.contains('@') || link.contains(['?', '#', '\\']) || link.contains(char::is_control)
        || path.trim_end_matches('/').split('/').any(|part| {
            let Ok(decoded) = percent_encoding::percent_decode_str(part).decode_utf8() else { return true };
            matches!(decoded.as_ref(), "" | "." | "..") || decoded.contains(['/', '\\', '%', '?', '#']) || decoded.contains(char::is_control)
        })
    {
        return Err(invalid.into());
    }
    sources::allowed_url(link)?;
    let url = Url::parse(link).map_err(|_| invalid)?;
    if url.as_str().len() > 2048 || !url.username().is_empty() || url.password().is_some() {
        return Err(invalid.into());
    }
    if url.path().to_ascii_lowercase().ends_with(".json") {
        return Ok((url.into(), None));
    }
    let Source::Git { repo, pick } = sources::from_link(url.as_str())? else { return Err(invalid.into()) };
    if repo.ends_with('/') || repo.to_ascii_lowercase().ends_with(".json") || !Url::parse(&repo).is_ok_and(|u| u.as_str() == repo) {
        return Err(invalid.into());
    }
    // Don't reinterpret an unrelated page (e.g. /blob/...) as a request for the latest release.
    let page = url.as_str().trim_end_matches('/').strip_prefix(&repo).ok_or(invalid)?;
    let page = page.strip_prefix(".git").unwrap_or(page);
    let page = page.strip_prefix("/-").unwrap_or(page);
    // A release page selects a particular first download, but updates belong to its repository.
    match pick {
        Pick::Releases if matches!(page, "" | "/releases" | "/releases/latest" | "/tags") => Ok((repo, None)),
        Pick::Tag(tag) if safe_tag(&tag) => Ok((repo, Some(tag))),
        _ => Err(invalid.into()),
    }
}

/// GitHub's latest-to-tag hop must stay on the exact repository and file. Only its release
/// endpoint may hand off to its signed object store. No user redirects, even on the same host.
fn github_hop(from: &Url, to: &Url) -> bool {
    let Some(path) = from.as_str().strip_prefix("https://github.com/") else { return false };
    match path.split('/').collect::<Vec<_>>().as_slice() {
        [owner, repo, "releases", "latest", "download", file] => {
            let prefix = format!("https://github.com/{owner}/{repo}/releases/download/");
            to.as_str().strip_prefix(&prefix).and_then(|p| p.split_once('/')).is_some_and(|(tag, name)| safe_tag(tag) && name == *file)
        }
        [_, _, "releases", "download", tag, _] if safe_tag(tag) => {
            to.as_str().starts_with("https://release-assets.githubusercontent.com/github-production-release-asset/")
        }
        _ => false,
    }
}

async fn get(client: &Client, url: &str) -> Result<Option<Vec<u8>>, String> {
    let message = |e: reqwest::Error| e.without_url().to_string();
    let mut response = client.get(url).send().await.map_err(message)?;
    match response.status() {
        StatusCode::OK => (),
        StatusCode::NOT_FOUND => return Ok(None),
        status if status.is_redirection() => return Err("theme source redirected; review the new URL separately".into()),
        status => return Err(format!("theme download: {status}")),
    }
    if response.content_length().is_some_and(|n| n > MAX_BYTES as u64) {
        return Err("theme download exceeds 64 KiB".into());
    }
    let mut bytes = Vec::new();
    while let Some(chunk) = response.chunk().await.map_err(message)? {
        if bytes.len() + chunk.len() > MAX_BYTES {
            return Err("theme download exceeds 64 KiB".into());
        }
        bytes.extend_from_slice(&chunk);
    }
    Ok(Some(bytes))
}

async fn release(client: &Client, repo: &str, tag: &str) -> Result<Option<Vec<u8>>, String> {
    if let Some(bytes) = get(client, &format!("{repo}/releases/download/{tag}/theme.json")).await? {
        return Ok(Some(bytes));
    }
    get(client, &format!("{repo}/-/releases/{tag}/downloads/theme.json")).await
}

async fn fetch(client: &Client, url: &str, tag: Option<&str>) -> Result<Option<Vec<u8>>, String> {
    if let Some(tag) = tag {
        return release(client, url, tag).await;
    }
    if url.to_ascii_lowercase().ends_with(".json") {
        return get(client, url).await;
    }
    if let Some(bytes) = get(client, &format!("{url}/releases/latest/download/theme.json")).await? {
        return Ok(Some(bytes));
    }
    // Forges without /latest: same smart-HTTP advertisement and version ordering as plugin releases,
    // but read it through this command's bounded transport, never the plugin archive downloader.
    for suffix in ["", ".git"] {
        let Some(body) = get(client, &format!("{url}{suffix}/info/refs?service=git-upload-pack")).await? else { continue };
        let refs = sources::parse_refs(&body)?;
        for (tag, _) in sources::release_candidates(&refs.tags).into_iter().take(3) {
            if safe_tag(tag) {
                if let Some(bytes) = release(client, url, tag).await? {
                    return Ok(Some(bytes));
                }
            }
        }
        break;
    }
    Ok(None)
}

pub(crate) async fn download(link: &str) -> Result<StagedTheme, String> {
    let (url, tag) = source(link)?;
    crate::api::install_crypto();
    let client = Client::builder().no_proxy().user_agent("Vertex")
        .resolve_to_addrs("localhost", &[([127, 0, 0, 1], 0).into(), (std::net::Ipv6Addr::LOCALHOST, 0).into()])
        .redirect(reqwest::redirect::Policy::custom(|attempt| {
            if attempt.previous().last().is_some_and(|from| github_hop(from, attempt.url())) {
                attempt.follow()
            } else {
                attempt.stop()
            }
        }))
        .build().map_err(|e| e.to_string())?;
    let bytes = tokio::time::timeout(Duration::from_secs(20), fetch(&client, &url, tag.as_deref())).await
        .map_err(|_| "theme download timed out")??.ok_or("no theme.json at this source")?;
    let text = String::from_utf8(bytes).map_err(|_| "theme is not UTF-8")?;
    Ok(StagedTheme { text, source: Some(url) })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn theme_sources_reject_paths_credentials_and_traversal() {
        for link in [
            "/tmp/notes.json", "notes/my.json", "C:\\notes.json", "file:///tmp/doc.json", "http://forge.example/o/r",
            "https://person:password@forge.example/o/r", "https://person@forge.example/theme.json",
            "https://forge.example/theme.json?key=secret", "https://forge.example/o/r#branch",
            "https://forge.example/o/../theme.json", "https://forge.example/o/%2e./theme.json",
            "https://forge.example/o/..%2ftheme.json", "https://forge.example/o/%252e%252e/theme.json",
            "https://forge.example/o/r/releases/tag/..\\theme.json", "https://forge.example/o/r/...git",
            "https://forge.example/o/r/tree/main", "https://forge.example/o/r/blob/main/README", "https://forge.example/theme.zip",
        ] {
            assert!(source(link).is_err(), "{link}");
        }
        assert_eq!(source("https://GitHub.com/o/r.git/").unwrap(), ("https://github.com/o/r".into(), None));
        assert_eq!(source("https://gitlab.com/g/r/-/releases/v1").unwrap(), ("https://gitlab.com/g/r".into(), Some("v1".into())));
    }

    #[test]
    fn theme_github_redirects_never_switch_repository_or_asset() {
        let latest = Url::parse("https://github.com/o/r/releases/latest/download/theme.json").unwrap();
        let tagged = Url::parse("https://github.com/o/r/releases/download/v1/theme.json").unwrap();
        let object = Url::parse("https://release-assets.githubusercontent.com/github-production-release-asset/1/a?sig=1").unwrap();
        assert!(github_hop(&latest, &tagged));
        assert!(github_hop(&tagged, &object));
        assert!(!github_hop(&object, &tagged));
        for link in [
            "https://github.com/o/other/releases/download/v1/theme.json",
            "https://github.com/o/r/releases/download/v1/plugin.zip",
            "https://release-assets.githubusercontent.com.example/github-production-release-asset/1/a",
            "https://other@release-assets.githubusercontent.com/github-production-release-asset/1/a",
            "http://release-assets.githubusercontent.com/github-production-release-asset/1/a",
        ] {
            let to = Url::parse(link).unwrap();
            assert!(!github_hop(&latest, &to) && !github_hop(&tagged, &to), "{link}");
        }
    }

    #[test]
    fn theme_rechecks_repository_not_tag_and_never_follows_a_changed_source() {
        let (base, log) = sources::tests::local_forge();
        let repo = format!("{base}/gh/o/r");
        let version = |s: &StagedTheme| serde_json::from_str::<Value>(&s.text).unwrap()["version"].clone();
        tauri::async_runtime::block_on(async {
            let old = download(&format!("{repo}/releases/tag/v0.1.0")).await.unwrap();
            assert_eq!(version(&old), "0.1.0");
            assert_eq!(old.source.as_deref(), Some(repo.as_str()));
            let update = download(old.source.as_deref().unwrap()).await.unwrap();
            assert_eq!(update.source, old.source);
            assert_eq!(version(&update), "0.2.0");
            let gitlab = download(&format!("{base}/gl/g/r/-/releases")).await.unwrap();
            assert_eq!(version(&gitlab), "0.2.0");
            let direct = format!("{repo}/releases/download/v0.1.0/theme.json");
            let pinned = download(&direct).await.unwrap();
            assert_eq!(pinned.source.as_deref(), Some(direct.as_str()));
            for file in ["redirect", "oversize", "stream", "invalid"] {
                assert!(download(&format!("{base}/{file}.json")).await.is_err(), "{file}");
            }
        });
        assert!(!log.lock().unwrap().iter().any(|s| s.contains("changed.json")));
    }
}
