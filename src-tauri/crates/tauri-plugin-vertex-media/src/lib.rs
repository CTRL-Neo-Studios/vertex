//! Now Playing's system side (plugin `vertex-media`, for the core plugin `now-playing`): the system's audio as the line's
//! bands, the output's volume, what's playing and its controls (`system.rs` per system; every system answers with the
//! types here, and says what it can do with `media_capabilities`).
//!
//! The bands: one capture for the app, started by the first listener and torn down after the last; every ~33 ms a
//! thread turns the latest samples into `bands::BANDS` levels (0–255) and sends them to each listener as raw bytes. A
//! pause sends one frame of zeros, then nothing until sound comes back.

mod bands;
#[cfg(target_os = "macos")]
mod tap;
#[cfg(windows)]
#[path = "loopback.rs"]
mod tap;
#[cfg(not(any(target_os = "macos", windows)))]
mod tap {
    pub struct Tap {
        pub sample_rate: f32,
    }
    pub fn start(_: std::sync::Arc<std::sync::Mutex<crate::Ring>>) -> Result<Tap, String> {
        Err("unsupported".into())
    }
}
#[cfg(target_os = "macos")]
mod system;
#[cfg(windows)]
#[path = "system_windows.rs"]
mod system;
#[cfg(not(any(target_os = "macos", windows)))]
mod system {
    //! A system without Now Playing yet: it can do nothing, and every call says `unsupported`.
    use crate::{Capabilities, NowPlaying, Player, Volume};
    pub fn capabilities() -> Capabilities {
        Capabilities { platform: std::env::consts::OS, levels: false, now_playing: false, volume: false, controls: false }
    }
    pub fn now_playing() -> Result<Option<NowPlaying>, String> {
        Err("unsupported".into())
    }
    pub fn volume() -> Result<Volume, String> {
        Err("unsupported".into())
    }
    pub fn set_volume(_: f32) -> Result<(), String> {
        Err("unsupported".into())
    }
    pub fn player() -> Result<Option<Player>, String> {
        Err("unsupported".into())
    }
    pub fn command(_: &str, _: &str) -> Result<(), String> {
        Err("unsupported".into())
    }
    pub fn seek(_: &str, _: f64) -> Result<(), String> {
        Err("unsupported".into())
    }
}

/// What this system can do, so the plugin draws only what works. With nothing, the line stays the plain hairline.
#[derive(Serialize, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Capabilities {
    /// `macos`, `windows`, `linux`: what the plugin's words name.
    pub platform: &'static str,
    /// `media_levels_listen` can capture the system's sound.
    pub levels: bool,
    pub now_playing: bool,
    pub volume: bool,
    /// `media_player` can name an app to control.
    pub controls: bool,
}

#[derive(Serialize, Debug, PartialEq)]
pub struct Volume {
    /// 0–1.
    pub volume: f32,
    pub muted: bool,
}

/// A track as the system reports it. `elapsed` is the position at `timestamp`; the position now is
/// `elapsed + rate × (now − timestamp)`.
#[derive(Serialize, Deserialize, Debug, PartialEq)]
pub struct NowPlaying {
    /// The app playing: a bundle id on macOS.
    pub app: Option<String>,
    pub playing: bool,
    pub title: Option<String>,
    pub artist: Option<String>,
    pub album: Option<String>,
    /// Seconds.
    pub duration: Option<f64>,
    pub elapsed: Option<f64>,
    pub rate: Option<f64>,
    /// ISO 8601.
    pub timestamp: Option<String>,
}

/// The app the popover's controls go to, as `media_command` and `media_seek` name it, and what it lets them do.
#[derive(Serialize, Debug, PartialEq)]
pub struct Player {
    pub app: String,
    /// `playing` or `paused`.
    pub state: String,
    pub can: Can,
}

#[derive(Serialize, Debug, PartialEq, Clone, Copy)]
#[serde(rename_all = "camelCase")]
pub struct Can {
    pub play_pause: bool,
    pub next: bool,
    pub previous: bool,
    pub seek: bool,
}

pub use bands::BANDS;
use serde::{Deserialize, Serialize};
use std::collections::{HashMap, VecDeque};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex, PoisonError};
use std::thread::JoinHandle;
use std::time::Duration;
use tauri::ipc::{Channel, InvokeResponseBody};
use tauri::plugin::{Builder, TauriPlugin};
use tauri::{Manager, RunEvent, Runtime, State, Webview, WindowEvent};
use tauri_plugin_vertex::api;

/// The core plugin whose windows may call this.
pub const PLUGIN: &str = "now-playing";

/// Session windows draw the line and its popover.
pub const GRANTS: api::Grants = &[(
    api::WindowKind::Session,
    &[
        "vertex-media:allow-media-levels-listen",
        "vertex-media:allow-media-levels-stop",
        "vertex-media:allow-media-volume",
        "vertex-media:allow-media-set-volume",
        "vertex-media:allow-media-player",
        "vertex-media:allow-media-command",
        "vertex-media:allow-media-now-playing",
        "vertex-media:allow-media-seek",
        "vertex-media:allow-media-capabilities",
    ],
)];

const FRAME: Duration = Duration::from_millis(33);
/// Silent frames (no new samples, or every band near zero) before the zero frame; about half a second.
const QUIET: u32 = 15;
const NEAR_ZERO: u8 = 8;

/// The latest mono samples, and how many were ever written (no new ones since the last frame is silence: a paused
/// player stops the tap's buffers rather than sending zeros).
pub struct Ring {
    samples: VecDeque<f32>,
    written: u64,
}

impl Ring {
    fn new() -> Self {
        Self { samples: VecDeque::with_capacity(2 * bands::SIZE), written: 0 }
    }

    /// Keeps the latest `2 * SIZE`; makes room first, so the deque never grows on the audio thread.
    fn push(&mut self, samples: impl ExactSizeIterator<Item = f32>) {
        let (cap, len) = (self.samples.capacity(), samples.len());
        let n = len.min(cap);
        let over = (self.samples.len() + n).saturating_sub(cap);
        self.samples.drain(..over.min(self.samples.len()));
        self.samples.extend(samples.skip(len - n));
        self.written += n as u64;
    }
}

type Sender = Box<dyn Fn(&[u8; BANDS]) + Send>;

struct Listener {
    window: String,
    send: Sender,
}

struct Running {
    stop: Arc<AtomicBool>,
    thread: JoinHandle<()>,
    _tap: tap::Tap,
}

#[derive(Default)]
struct Shared {
    next: u32,
    listeners: HashMap<u32, Listener>,
    running: Option<Running>,
}

#[derive(Default)]
pub struct Levels(Arc<Mutex<Shared>>);

impl Levels {
    /// Adds a listener, starting the capture if it's the first.
    pub fn listen(&self, window: String, send: Sender) -> Result<u32, String> {
        let mut state = self.0.lock().unwrap_or_else(PoisonError::into_inner);
        if state.running.is_none() {
            state.running = Some(self.start()?);
        }
        state.next += 1;
        let id = state.next;
        state.listeners.insert(id, Listener { window, send });
        Ok(id)
    }

    pub fn stop(&self, id: u32) {
        self.remove(|l_id, _| l_id == id);
    }

    /// A window gone: its listeners with it.
    pub fn drop_window(&self, label: &str) {
        self.remove(|_, l| l.window == label);
    }

    fn remove(&self, which: impl Fn(u32, &Listener) -> bool) {
        let running = {
            let mut state = self.0.lock().unwrap_or_else(PoisonError::into_inner);
            state.listeners.retain(|&id, l| !which(id, l));
            if state.listeners.is_empty() { state.running.take() } else { None }
        };
        // Joined outside the lock: the thread takes it to send.
        if let Some(Running { stop, thread, _tap }) = running {
            stop.store(true, Ordering::Relaxed);
            let _ = thread.join();
            drop(_tap);
        }
    }

    fn start(&self) -> Result<Running, String> {
        let ring = Arc::new(Mutex::new(Ring::new()));
        let tap = tap::start(ring.clone())?;
        let stop = Arc::new(AtomicBool::new(false));
        let (state, stopped, rate) = (self.0.clone(), stop.clone(), tap.sample_rate);
        let thread = std::thread::Builder::new()
            .name("vertex-media-levels".into())
            .spawn(move || {
                let mut analyzer = bands::Analyzer::new(rate);
                let mut samples = Vec::with_capacity(bands::SIZE);
                let (mut seen, mut quiet) = (0u64, 0u32);
                // By deadline, so the work between sleeps doesn't slow the rate.
                let mut next = std::time::Instant::now();
                while !stopped.load(Ordering::Relaxed) {
                    next += FRAME;
                    std::thread::sleep(next.saturating_duration_since(std::time::Instant::now()));
                    let fresh = {
                        let ring = ring.lock().unwrap_or_else(PoisonError::into_inner);
                        samples.clear();
                        samples.extend(ring.samples.range(ring.samples.len().saturating_sub(bands::SIZE)..));
                        std::mem::replace(&mut seen, ring.written) != ring.written
                    };
                    let mut frame = if fresh { analyzer.bands(&samples) } else { [0; BANDS] };
                    if frame.iter().all(|&b| b < NEAR_ZERO) {
                        quiet += 1;
                        if quiet > QUIET {
                            continue;
                        }
                        if quiet == QUIET {
                            frame = [0; BANDS];
                        }
                    } else {
                        quiet = 0;
                    }
                    let state = state.lock().unwrap_or_else(PoisonError::into_inner);
                    for listener in state.listeners.values() {
                        (listener.send)(&frame);
                    }
                }
            })
            .map_err(|e| e.to_string())?;
        Ok(Running { stop, thread, _tap: tap })
    }
}

/// Starts sending the line's bands to `channel` (raw bytes, `BANDS` of them a frame); answers the listener's id.
#[tauri::command]
fn media_levels_listen<R: Runtime>(webview: Webview<R>, levels: State<'_, Levels>, channel: Channel<InvokeResponseBody>) -> Result<u32, String> {
    let send = Box::new(move |frame: &[u8; BANDS]| {
        let _ = channel.send(InvokeResponseBody::Raw(frame.to_vec()));
    });
    levels.listen(webview.label().to_string(), send)
}

#[tauri::command]
fn media_levels_stop(levels: State<'_, Levels>, id: u32) {
    levels.stop(id);
}

/// What this system can do (`Capabilities`): the plugin asks once and draws only that. Off the main thread: it opens
/// the output device to see whether it has a volume.
#[tauri::command]
async fn media_capabilities() -> Result<Capabilities, String> {
    api::blocking(|| Ok(system::capabilities())).await
}

/// The default output's volume (0–1) and mute; `unsupported` for a device without a volume.
#[tauri::command]
async fn media_volume() -> Result<Volume, String> {
    api::blocking(system::volume).await
}

#[tauri::command]
async fn media_set_volume(volume: f32) -> Result<(), String> {
    api::blocking(move || system::set_volume(volume)).await
}

/// The app the controls go to and what it allows; `null` when there's none (no controls to draw).
#[tauri::command]
async fn media_player() -> Result<Option<Player>, String> {
    api::blocking(system::player).await
}

/// `play_pause`, `next` or `previous` to the `app` `media_player` named; `not-playing` when another app plays now.
#[tauri::command]
async fn media_command(app: String, command: String) -> Result<(), String> {
    api::blocking(move || system::command(&app, &command)).await
}

/// Moves the `app`'s track to `seconds`; `not-playing` as `media_command`.
#[tauri::command]
async fn media_seek(app: String, seconds: f64) -> Result<(), String> {
    api::blocking(move || system::seek(&app, seconds)).await
}

/// The track the system says is playing (any app): title, artist, position, the app; `null` when none; `unsupported`
/// when the system won't say. One call is ~80 ms on macOS; the popover asks while it's open.
#[tauri::command]
async fn media_now_playing() -> Result<Option<NowPlaying>, String> {
    api::blocking(system::now_playing).await
}

pub fn init<R: Runtime>() -> TauriPlugin<R> {
    Builder::new("vertex-media")
        .invoke_handler(tauri::generate_handler![media_capabilities, media_levels_listen, media_levels_stop, media_volume, media_set_volume, media_player, media_command, media_now_playing, media_seek])
        .setup(|app, _api| {
            app.manage(Levels::default());
            api::grant(app, PLUGIN, GRANTS);
            Ok(())
        })
        .on_event(|app, event| {
            if let RunEvent::WindowEvent { label, event: WindowEvent::Destroyed, .. } = event {
                app.state::<Levels>().drop_window(label);
            }
        })
        .build()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_ring_keeps_the_latest_and_counts_what_came() {
        let mut ring = Ring::new();
        let cap = ring.samples.capacity();
        ring.push((0..10).map(|i| i as f32));
        ring.push((0..cap + 5).map(|i| i as f32));
        assert_eq!(ring.samples.len(), cap);
        assert_eq!(ring.samples.back(), Some(&((cap + 4) as f32)));
        assert_eq!(ring.samples.front(), Some(&5.0));
        assert_eq!(ring.written, (10 + cap) as u64);
        assert_eq!(ring.samples.capacity(), cap);
    }
}
