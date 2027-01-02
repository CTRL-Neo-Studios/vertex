//! Now Playing on Windows: the System Media Transport Controls (what the media flyout by the volume shows), so any app
//! that publishes to them (Spotify, browsers, most players) gives its track and takes play/pause, next, previous and
//! seek, as far as it allows each. Asked of the current session, the one the flyout shows. The volume is the default
//! output's endpoint volume.

use crate::tap::default_output;
use crate::{Can, Capabilities, NowPlaying, Player, Volume};
use std::sync::LazyLock;
use windows::Media::Control::{
    GlobalSystemMediaTransportControlsSession as Session, GlobalSystemMediaTransportControlsSessionManager as Manager,
    GlobalSystemMediaTransportControlsSessionPlaybackStatus as Status,
};
use windows::Win32::Media::Audio::Endpoints::IAudioEndpointVolume;
use windows::Win32::System::Com::{CoIncrementMTAUsage, CLSCTX_ALL};

pub fn capabilities() -> Capabilities {
    Capabilities { platform: "windows", levels: true, now_playing: true, volume: endpoint_volume().is_ok(), controls: true }
}

/// The calls come from Tauri's blocking pool, whose threads never set up COM: keeping a multithreaded apartment for
/// the process lets any thread call COM and WinRT. Taken once, never let go.
fn mta() {
    static MTA: LazyLock<()> = LazyLock::new(|| {
        let _ = unsafe { CoIncrementMTAUsage() };
    });
    LazyLock::force(&MTA);
}

/// The session the flyout shows; `None` when nothing has one. `unsupported` when the system has no such controls
/// (Windows before 10 1809, or Windows Server without the media feature).
fn session() -> Result<Option<Session>, String> {
    mta();
    let manager = Manager::RequestAsync().and_then(|op| op.join()).map_err(|_| "unsupported".to_string())?;
    // No session is a null, which `windows` gives as an error.
    Ok(manager.GetCurrentSession().ok())
}

/// WinRT time spans are 100 ns ticks.
const TICKS: f64 = 10_000_000.0;
/// Ticks from 1601-01-01 (WinRT's `DateTime`) to 1970-01-01.
const UNIX_EPOCH: i64 = 116_444_736_000_000_000;

fn unix_ms(universal_time: i64) -> i64 {
    (universal_time - UNIX_EPOCH) / 10_000
}

/// A Unix time in milliseconds as ISO 8601 in UTC (`NowPlaying.timestamp`, as macOS gives it), by the civil-from-days
/// algorithm (Howard Hinnant's), so no date library for one string.
fn iso(ms: i64) -> String {
    let (secs, millis) = (ms.div_euclid(1000), ms.rem_euclid(1000));
    let (days, rest) = (secs.div_euclid(86_400), secs.rem_euclid(86_400));
    let z = days + 719_468;
    let (era, doe) = (z.div_euclid(146_097), z.rem_euclid(146_097));
    let yoe = (doe - doe / 1_460 + doe / 36_524 - doe / 146_096) / 365;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let day = doy - (153 * mp + 2) / 5 + 1;
    let month = if mp < 10 { mp + 3 } else { mp - 9 };
    let year = yoe + era * 400 + i64::from(month <= 2);
    format!("{year:04}-{month:02}-{day:02}T{:02}:{:02}:{:02}.{millis:03}Z", rest / 3_600, rest % 3_600 / 60, rest % 60)
}

pub fn now_playing() -> Result<Option<NowPlaying>, String> {
    let Some(session) = session()? else { return Ok(None) };
    let info = session.GetPlaybackInfo().map_err(|e| e.to_string())?;
    let playing = info.PlaybackStatus().ok() == Some(Status::Playing);
    let props = session.TryGetMediaPropertiesAsync().and_then(|op| op.join()).ok();
    let text = |value: Option<windows::core::Result<windows::core::HSTRING>>| value.and_then(Result::ok).map(|h| h.to_string()).filter(|t| !t.is_empty());
    // The position is on the timeline from `StartTime` (0 for nearly every app), taken at `LastUpdatedTime`.
    let (duration, elapsed, timestamp) = match session.GetTimelineProperties() {
        Ok(t) => {
            let start = t.StartTime().map_or(0, |s| s.Duration);
            let end = t.EndTime().map_or(0, |s| s.Duration);
            let position = t.Position().map_or(0, |s| s.Duration);
            let at = t.LastUpdatedTime().ok().map(|d| d.UniversalTime).filter(|&u| u > 0);
            ((end > start).then(|| (end - start) as f64 / TICKS), Some((position - start) as f64 / TICKS), at.map(|u| iso(unix_ms(u))))
        }
        Err(_) => (None, None, None),
    };
    Ok(Some(NowPlaying {
        app: session.SourceAppUserModelId().ok().map(|h| h.to_string()),
        playing,
        title: text(props.as_ref().map(|p| p.Title())),
        artist: text(props.as_ref().map(|p| p.Artist())),
        album: text(props.as_ref().map(|p| p.AlbumTitle())),
        duration,
        elapsed,
        rate: Some(if playing { info.PlaybackRate().and_then(|r| r.Value()).unwrap_or(1.0) } else { 0.0 }),
        timestamp,
    }))
}

/// The session's app and what its controls allow; `None` when nothing has a session.
pub fn player() -> Result<Option<Player>, String> {
    let Some(session) = session()? else { return Ok(None) };
    let info = session.GetPlaybackInfo().map_err(|e| e.to_string())?;
    let controls = info.Controls().map_err(|e| e.to_string())?;
    let on = |allowed: windows::core::Result<bool>| allowed.unwrap_or(false);
    Ok(Some(Player {
        app: session.SourceAppUserModelId().map_err(|e| e.to_string())?.to_string(),
        state: if info.PlaybackStatus().ok() == Some(Status::Playing) { "playing" } else { "paused" }.into(),
        can: Can {
            play_pause: on(controls.IsPlayPauseToggleEnabled()),
            next: on(controls.IsNextEnabled()),
            previous: on(controls.IsPreviousEnabled()),
            seek: on(controls.IsPlaybackPositionEnabled()),
        },
    }))
}

/// The current session if it's `app`'s: a click mustn't land on an app the popover wasn't showing (`not-playing`).
fn controlled(app: &str) -> Result<Session, String> {
    let session = session()?.ok_or_else(|| "not-playing".to_string())?;
    let current = session.SourceAppUserModelId().map_err(|e| e.to_string())?;
    if current.to_string() == app { Ok(session) } else { Err("not-playing".into()) }
}

/// What an app's answer means: `false` is the app refusing (the control is off for this track).
fn done(answer: windows::core::Result<bool>) -> Result<(), String> {
    match answer {
        Ok(true) => Ok(()),
        Ok(false) => Err("refused".into()),
        Err(e) => Err(e.to_string()),
    }
}

pub fn command(app: &str, command: &str) -> Result<(), String> {
    if !matches!(command, "play_pause" | "next" | "previous") {
        return Err(format!("not a control: {command:?}"));
    }
    let session = controlled(app)?;
    done(match command {
        "play_pause" => session.TryTogglePlayPauseAsync(),
        "next" => session.TrySkipNextAsync(),
        _ => session.TrySkipPreviousAsync(),
    }
    .and_then(|op| op.join()))
}

pub fn seek(app: &str, seconds: f64) -> Result<(), String> {
    if !seconds.is_finite() || seconds < 0.0 {
        return Err(format!("not a position: {seconds}"));
    }
    let session = controlled(app)?;
    let start = session.GetTimelineProperties().and_then(|t| t.StartTime()).map_or(0, |s| s.Duration);
    done(session.TryChangePlaybackPositionAsync(start + (seconds * TICKS) as i64).and_then(|op| op.join()))
}

/// The default output's volume control; `unsupported` when there's no output.
fn endpoint_volume() -> Result<IAudioEndpointVolume, String> {
    mta();
    let device = default_output().map_err(|_| "unsupported".to_string())?;
    unsafe { device.Activate(CLSCTX_ALL, None) }.map_err(|_| "unsupported".to_string())
}

pub fn volume() -> Result<Volume, String> {
    let control = endpoint_volume()?;
    unsafe {
        Ok(Volume {
            volume: control.GetMasterVolumeLevelScalar().map_err(|e| e.to_string())?,
            muted: control.GetMute().map_err(|e| e.to_string())?.as_bool(),
        })
    }
}

/// Sets the volume; above zero it also unmutes, as the system's own slider does.
pub fn set_volume(volume: f32) -> Result<(), String> {
    let control = endpoint_volume()?;
    unsafe {
        control.SetMasterVolumeLevelScalar(volume.clamp(0.0, 1.0), std::ptr::null()).map_err(|e| e.to_string())?;
        if volume > 0.0 && control.GetMute().is_ok_and(|m| m.as_bool()) {
            control.SetMute(false, std::ptr::null()).map_err(|e| e.to_string())?;
        }
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn winrt_times_read_as_iso_in_utc() {
        assert_eq!(iso(0), "1970-01-01T00:00:00.000Z");
        assert_eq!(iso(951_782_400_000), "2000-02-29T00:00:00.000Z");
        assert_eq!(iso(unix_ms(134_400_939_202_120_000)), "2026-11-25T15:25:20.212Z");
    }

    #[test]
    fn a_bad_control_or_position_is_refused_before_any_app_is_asked() {
        assert!(command("Spotify.exe", "quit").unwrap_err().contains("not a control"));
        assert!(seek("Spotify.exe", -1.0).unwrap_err().contains("not a position"));
        assert!(seek("Spotify.exe", f64::NAN).unwrap_err().contains("not a position"));
    }
}
