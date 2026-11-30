//! The system's audio on Windows: a WASAPI loopback capture of the default output, in shared mode at its mix format.
//! It asks no permission. A thread of its own polls the capture every 10 ms, mixes each packet to mono into the ring,
//! and reopens the capture when the output goes away or the default output changes. Windows sends no packets (or
//! silent ones, skipped) while nothing plays, so a pause reads as silence as the macOS tap does.

use crate::Ring;
use std::ptr;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::mpsc;
use std::sync::{Arc, Mutex, PoisonError};
use std::thread::JoinHandle;
use std::time::{Duration, Instant};
use windows::Win32::Media::Audio::{
    eConsole, eRender, IAudioCaptureClient, IAudioClient, IMMDevice, IMMDeviceEnumerator, MMDeviceEnumerator, AUDCLNT_BUFFERFLAGS_SILENT,
    AUDCLNT_SHAREMODE_SHARED, AUDCLNT_STREAMFLAGS_LOOPBACK, WAVEFORMATEX, WAVEFORMATEXTENSIBLE,
};
use windows::Win32::System::Com::{CoCreateInstance, CoInitializeEx, CoTaskMemFree, CoUninitialize, CLSCTX_ALL, COINIT_MULTITHREADED};

const POLL: Duration = Duration::from_millis(10);
/// How often the default output is asked for, to follow a switch (speakers to headphones).
const CHECK: Duration = Duration::from_secs(1);
/// The capture's buffer, in 100 ns units: 200 ms, far more than one poll gathers.
const BUFFER: i64 = 2_000_000;

pub struct Tap {
    /// The rate the capture opened at. ponytail: kept for the session; an output switch to another rate shifts the
    /// bands (by the ratio) until the line is turned off and on; pass the rate with each frame if that's noticed.
    pub sample_rate: f32,
    stop: Arc<AtomicBool>,
    thread: Option<JoinHandle<()>>,
}

/// Starts capturing into `ring`; fails with what went wrong if the first capture can't open (no output device).
pub fn start(ring: Arc<Mutex<Ring>>) -> Result<Tap, String> {
    let stop = Arc::new(AtomicBool::new(false));
    let (ready, opened) = mpsc::channel();
    let stopped = stop.clone();
    let thread = std::thread::Builder::new().name("vertex-media-loopback".into()).spawn(move || run(&ring, &stopped, ready)).map_err(|e| e.to_string())?;
    match opened.recv() {
        Ok(Ok(sample_rate)) => Ok(Tap { sample_rate, stop, thread: Some(thread) }),
        Ok(Err(e)) => {
            let _ = thread.join();
            Err(e)
        }
        Err(_) => Err("the capture thread ended".into()),
    }
}

impl Drop for Tap {
    fn drop(&mut self) {
        self.stop.store(true, Ordering::Relaxed);
        if let Some(thread) = self.thread.take() {
            let _ = thread.join();
        }
    }
}

/// The capture thread: COM for itself, the first capture's result to `start`, then polling until stopped.
fn run(ring: &Mutex<Ring>, stop: &AtomicBool, ready: mpsc::Sender<Result<f32, String>>) {
    if let Err(e) = unsafe { CoInitializeEx(None, COINIT_MULTITHREADED) }.ok() {
        let _ = ready.send(Err(format!("COM: {e}")));
        return;
    }
    let mut capture = match Capture::open() {
        Ok(c) => {
            let _ = ready.send(Ok(c.rate));
            Some(c)
        }
        Err(e) => {
            let _ = ready.send(Err(e));
            unsafe { CoUninitialize() };
            return;
        }
    };
    let mut checked = Instant::now();
    while !stop.load(Ordering::Relaxed) {
        std::thread::sleep(POLL);
        // A failure (the device unplugged or disabled) drops the capture; the next check opens the default again.
        if capture.as_ref().is_some_and(|c| c.drain(ring).is_err()) {
            capture = None;
        }
        if checked.elapsed() >= CHECK {
            checked = Instant::now();
            let current = default_output().and_then(|d| device_id(&d)).ok();
            if capture.as_ref().map(|c| &c.device) != current.as_ref() {
                capture = Capture::open().ok();
            }
        }
    }
    drop(capture);
    unsafe { CoUninitialize() };
}

/// How the mix format's samples are stored.
#[derive(Clone, Copy, Debug, PartialEq)]
enum Kind {
    F32,
    I16,
    I32,
}

const WAVE_FORMAT_PCM: u16 = 1;
const WAVE_FORMAT_IEEE_FLOAT: u16 = 3;
const WAVE_FORMAT_EXTENSIBLE: u16 = 0xFFFE;

/// The kind for a format `tag` (an extensible format's sub-format GUID starts with the tag it stands for) and sample size.
fn kind(tag: u16, bits: u16) -> Option<Kind> {
    match (tag, bits) {
        (WAVE_FORMAT_IEEE_FLOAT, 32) => Some(Kind::F32),
        (WAVE_FORMAT_PCM, 16) => Some(Kind::I16),
        (WAVE_FORMAT_PCM, 32) => Some(Kind::I32),
        _ => None,
    }
}

/// `data`'s frames (`channels` samples of `kind` each, little-endian) mixed to mono, -1..1.
fn mono(kind: Kind, data: &[u8], channels: usize) -> impl ExactSizeIterator<Item = f32> + '_ {
    let size = match kind {
        Kind::I16 => 2,
        Kind::F32 | Kind::I32 => 4,
    };
    data.chunks_exact(size * channels).map(move |frame| {
        let sum: f32 = frame
            .chunks_exact(size)
            .map(|s| match kind {
                Kind::F32 => f32::from_le_bytes([s[0], s[1], s[2], s[3]]),
                Kind::I16 => i16::from_le_bytes([s[0], s[1]]) as f32 / 32_768.0,
                Kind::I32 => i32::from_le_bytes([s[0], s[1], s[2], s[3]]) as f32 / 2_147_483_648.0,
            })
            .sum();
        sum / channels as f32
    })
}

/// The default output device; also the volume's (`system_windows.rs`).
pub(crate) fn default_output() -> Result<IMMDevice, String> {
    unsafe {
        let enumerator: IMMDeviceEnumerator = CoCreateInstance(&MMDeviceEnumerator, None, CLSCTX_ALL).map_err(|e| e.to_string())?;
        enumerator.GetDefaultAudioEndpoint(eRender, eConsole).map_err(|_| "no output device".to_string())
    }
}

fn device_id(device: &IMMDevice) -> Result<String, String> {
    unsafe {
        let id = device.GetId().map_err(|e| e.to_string())?;
        let text = id.to_string().map_err(|e| e.to_string());
        CoTaskMemFree(Some(id.0 as _));
        text
    }
}

/// The mix format, freed when dropped.
struct MixFormat(*mut WAVEFORMATEX);

impl Drop for MixFormat {
    fn drop(&mut self) {
        unsafe { CoTaskMemFree(Some(self.0 as _)) };
    }
}

/// One open loopback capture of one output device.
struct Capture {
    device: String,
    client: IAudioClient,
    capture: IAudioCaptureClient,
    kind: Kind,
    channels: usize,
    block: usize,
    rate: f32,
}

impl Capture {
    fn open() -> Result<Self, String> {
        let device = default_output()?;
        let id = device_id(&device)?;
        unsafe {
            let client: IAudioClient = device.Activate(CLSCTX_ALL, None).map_err(|e| e.to_string())?;
            let format = MixFormat(client.GetMixFormat().map_err(|e| e.to_string())?);
            let f = ptr::read_unaligned(format.0);
            let tag = if f.wFormatTag == WAVE_FORMAT_EXTENSIBLE && f.cbSize >= 22 {
                let sub = ptr::read_unaligned(format.0 as *const WAVEFORMATEXTENSIBLE).SubFormat;
                sub.data1 as u16
            } else {
                f.wFormatTag
            };
            let bits = f.wBitsPerSample;
            let kind = kind(tag, bits).ok_or_else(|| format!("the output's format isn't one Vertex reads ({tag}, {bits} bits)"))?;
            client.Initialize(AUDCLNT_SHAREMODE_SHARED, AUDCLNT_STREAMFLAGS_LOOPBACK, BUFFER, 0, format.0, None).map_err(|e| e.to_string())?;
            let capture: IAudioCaptureClient = client.GetService().map_err(|e| e.to_string())?;
            client.Start().map_err(|e| e.to_string())?;
            Ok(Self { device: id, client, capture, kind, channels: f.nChannels.max(1) as usize, block: f.nBlockAlign as usize, rate: f.nSamplesPerSec as f32 })
        }
    }

    /// Every packet waiting, into the ring; silent ones skipped.
    fn drain(&self, ring: &Mutex<Ring>) -> windows::core::Result<()> {
        unsafe {
            while self.capture.GetNextPacketSize()? > 0 {
                let (mut data, mut frames, mut flags) = (ptr::null_mut(), 0u32, 0u32);
                self.capture.GetBuffer(&mut data, &mut frames, &mut flags, None, None)?;
                if flags & AUDCLNT_BUFFERFLAGS_SILENT.0 as u32 == 0 && !data.is_null() {
                    let bytes = std::slice::from_raw_parts(data, frames as usize * self.block);
                    ring.lock().unwrap_or_else(PoisonError::into_inner).push(mono(self.kind, bytes, self.channels));
                }
                self.capture.ReleaseBuffer(frames)?;
            }
        }
        Ok(())
    }
}

impl Drop for Capture {
    fn drop(&mut self) {
        unsafe {
            let _ = self.client.Stop();
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_mix_formats_windows_uses_are_read_and_others_refused() {
        assert_eq!(kind(WAVE_FORMAT_IEEE_FLOAT, 32), Some(Kind::F32));
        assert_eq!(kind(WAVE_FORMAT_PCM, 16), Some(Kind::I16));
        assert_eq!(kind(WAVE_FORMAT_PCM, 32), Some(Kind::I32));
        assert_eq!(kind(WAVE_FORMAT_PCM, 24), None);
        assert_eq!(kind(WAVE_FORMAT_IEEE_FLOAT, 64), None);
    }

    #[test]
    fn frames_are_mixed_to_mono() {
        let floats: Vec<u8> = [0.5f32, -0.5, 1.0, 0.0].iter().flat_map(|s| s.to_le_bytes()).collect();
        assert_eq!(mono(Kind::F32, &floats, 2).collect::<Vec<_>>(), [0.0, 0.5]);
        let shorts: Vec<u8> = [16_384i16, 16_384, -32_768, 0].iter().flat_map(|s| s.to_le_bytes()).collect();
        assert_eq!(mono(Kind::I16, &shorts, 2).collect::<Vec<_>>(), [0.5, -0.5]);
        let ints: Vec<u8> = [i32::MIN].iter().flat_map(|s| s.to_le_bytes()).collect();
        assert_eq!(mono(Kind::I32, &ints, 1).collect::<Vec<_>>(), [-1.0]);
        // A torn last frame is left out.
        assert_eq!(mono(Kind::F32, &floats[..12], 2).len(), 1);
    }
}
