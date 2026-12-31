use std::path::Path;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Mutex, OnceLock};
use std::thread;

use serde::Serialize;
use sysinfo::{ProcessRefreshKind, ProcessesToUpdate, System, get_current_pid};
use tauri::{AppHandle, Emitter, State};

use crate::audio::state::SharedAudioState;
use crate::integrity::{FlacIntegrityTarget, scan_flac_files};
use crate::library::{
    LibraryDb, ListeningCheckpointResult, ListeningHistoryStatus, ListeningSessionCheckpoint,
    ListeningStats, ListeningStatsDashboard, MediaServerInfo, Playlist, PlaylistImportResult,
    RankedTrack, ScanProgress, Track, TrackPreference,
};
use crate::network::media_server::{
    MediaServerInput, MediaServerSyncProgress, MediaServerSyncResult, MediaServerUpdateInput,
};
use crate::tags::{read_lrc_sidecar, read_tags};

#[derive(serde::Serialize)]
pub struct AppProcessStat {
    pub pid: u32,
    pub name: String,
    pub memory_bytes: u64,
}

#[derive(serde::Serialize)]
pub struct AppStats {
    pub memory_bytes: u64,
    pub cpu_percent: f32,
    pub processes: Vec<AppProcessStat>,
}

static SYS: OnceLock<Mutex<System>> = OnceLock::new();

fn sys() -> &'static Mutex<System> {
    SYS.get_or_init(|| Mutex::new(System::new()))
}

pub struct AppState {
    pub db: LibraryDb,
    pub discord: crate::network::discord::DiscordRpcService,
    pub phone_remote: crate::network::remote::PhoneRemoteService,
}

impl AppState {
    pub fn new(db: LibraryDb, shared_state: SharedAudioState) -> Self {
        let phone_remote =
            crate::network::remote::PhoneRemoteService::new(shared_state.clone(), db.clone());
        Self {
            db,
            discord: crate::network::discord::DiscordRpcService::new(shared_state),
            phone_remote,
        }
    }
}

// ---------------------------------------------------------------------------
// Library
// ---------------------------------------------------------------------------

#[tauri::command]
pub fn library_add_folder(state: State<'_, AppState>, path: String) -> Result<(), String> {
    state
        .db
        .add_folder(Path::new(&path))
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub fn library_remove_folder(state: State<'_, AppState>, path: String) -> Result<(), String> {
    state
        .db
        .remove_folder(Path::new(&path))
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub fn library_folders(state: State<'_, AppState>) -> Result<Vec<String>, String> {
    state.db.folders().map_err(|e| e.to_string())
}

#[tauri::command]
pub fn library_scan(state: State<'_, AppState>, app: AppHandle) -> Result<ScanProgress, String> {
    state.db.scan(app).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn library_remove_missing(state: State<'_, AppState>) -> Result<usize, String> {
    state.db.remove_missing().map_err(|e| e.to_string())
}

static FLAC_INTEGRITY_RUNNING: AtomicBool = AtomicBool::new(false);

struct FlacIntegrityRunGuard;

impl Drop for FlacIntegrityRunGuard {
    fn drop(&mut self) {
        FLAC_INTEGRITY_RUNNING.store(false, Ordering::SeqCst);
    }
}

/// Start a read-only FLAC integrity check in the background. Progress and the
/// final report are delivered through library:flac-integrity-* events.
#[tauri::command]
pub fn library_start_flac_integrity(
    app: AppHandle,
    state: State<'_, AppState>,
) -> Result<(), String> {
    if FLAC_INTEGRITY_RUNNING.swap(true, Ordering::SeqCst) {
        return Err("A FLAC integrity check is already running.".to_string());
    }

    let tracks = match state.db.flac_tracks() {
        Ok(tracks) => tracks,
        Err(error) => {
            FLAC_INTEGRITY_RUNNING.store(false, Ordering::SeqCst);
            return Err(error.to_string());
        }
    };
    let targets = tracks
        .into_iter()
        .map(|track| FlacIntegrityTarget {
            path: track.path,
            title: track.title,
        })
        .collect();

    thread::Builder::new()
        .name("flac-integrity".to_string())
        .spawn(move || {
            let _guard = FlacIntegrityRunGuard;
            let report = scan_flac_files(targets, |progress| {
                let _ = app.emit("library:flac-integrity-progress", progress);
            });
            let _ = app.emit("library:flac-integrity-complete", report);
        })
        .map(|_| ())
        .map_err(|error| {
            FLAC_INTEGRITY_RUNNING.store(false, Ordering::SeqCst);
            format!("Could not start FLAC integrity check: {error}")
        })
}

#[tauri::command]
pub fn library_tracks(
    state: State<'_, AppState>,
    offset: i64,
    limit: i64,
    query: Option<String>,
    artist: Option<String>,
    album: Option<String>,
) -> Result<Vec<Track>, String> {
    state
        .db
        .tracks(
            offset,
            limit,
            query.as_deref(),
            artist.as_deref(),
            album.as_deref(),
        )
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub fn library_track(state: State<'_, AppState>, path: String) -> Result<Option<Track>, String> {
    state.db.track(&path).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn library_art_cache_pending(state: State<'_, AppState>) -> Result<bool, String> {
    state
        .db
        .art_cache_migration_pending()
        .map_err(|error| error.to_string())
}

#[tauri::command]
pub fn library_artists(state: State<'_, AppState>) -> Result<Vec<crate::library::Artist>, String> {
    state.db.artists().map_err(|e| e.to_string())
}

#[tauri::command]
pub fn library_update_track_metadata(
    state: State<'_, AppState>,
    path: String,
    update: crate::library::TrackMetadataUpdate,
) -> Result<crate::library::Track, String> {
    state
        .db
        .update_track_metadata(&path, &update)
        .map_err(|error| error.to_string())
}

#[tauri::command]
pub fn library_artist_graph(
    state: State<'_, AppState>,
) -> Result<crate::library::ArtistGraphData, String> {
    state.db.artist_graph().map_err(|error| error.to_string())
}

#[tauri::command]
pub fn library_counts(state: State<'_, AppState>) -> Result<crate::library::LibraryCounts, String> {
    state.db.counts().map_err(|e| e.to_string())
}

#[tauri::command]
pub fn library_albums(
    state: State<'_, AppState>,
    artist: Option<String>,
    limit: Option<i64>,
    exclude_singles: Option<bool>,
    random: Option<bool>,
) -> Result<Vec<crate::library::Album>, String> {
    state
        .db
        .albums(
            artist.as_deref(),
            exclude_singles.unwrap_or(false),
            limit,
            random.unwrap_or(false),
        )
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub fn library_album_tracks(
    state: State<'_, AppState>,
    album: String,
    artist: Option<String>,
) -> Result<Vec<Track>, String> {
    state
        .db
        .album_tracks(&album, artist.as_deref())
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub fn library_artist_tracks(
    state: State<'_, AppState>,
    artist: String,
) -> Result<Vec<Track>, String> {
    state.db.artist_tracks(&artist).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn library_playlists(state: State<'_, AppState>) -> Result<Vec<Playlist>, String> {
    state.db.playlists().map_err(|error| error.to_string())
}

#[tauri::command]
pub fn library_create_playlist(state: State<'_, AppState>, name: String) -> Result<i64, String> {
    state
        .db
        .create_playlist(&name)
        .map_err(|error| error.to_string())
}

#[tauri::command]
pub fn library_create_dynamic_playlist(
    state: State<'_, AppState>,
    name: String,
    rules_json: String,
) -> Result<i64, String> {
    state
        .db
        .create_dynamic_playlist(&name, &rules_json)
        .map_err(|error| error.to_string())
}

#[tauri::command]
pub fn library_update_dynamic_playlist(
    state: State<'_, AppState>,
    playlist_id: i64,
    name: String,
    rules_json: String,
) -> Result<(), String> {
    state
        .db
        .update_dynamic_playlist(playlist_id, &name, &rules_json)
        .map_err(|error| error.to_string())
}

#[tauri::command]
pub async fn library_import_playlist(
    state: State<'_, AppState>,
    path: String,
) -> Result<PlaylistImportResult, String> {
    let db = state.db.clone();
    tauri::async_runtime::spawn_blocking(move || {
        let file = Path::new(&path);
        let entries = crate::playlist_import::parse_file(file)?;
        db.import_playlist(&crate::playlist_import::playlist_name(file), &entries)
    })
    .await
    .map_err(|error| error.to_string())?
    .map_err(|error| error.to_string())
}

#[tauri::command]
pub fn library_delete_playlist(state: State<'_, AppState>, playlist_id: i64) -> Result<(), String> {
    state
        .db
        .delete_playlist(playlist_id)
        .map_err(|error| error.to_string())
}

#[tauri::command]
pub fn library_track_playlist_ids(
    state: State<'_, AppState>,
    track_id: i64,
) -> Result<Vec<i64>, String> {
    state
        .db
        .track_playlist_ids(track_id)
        .map_err(|error| error.to_string())
}

#[tauri::command]
pub fn library_add_track_to_playlist(
    state: State<'_, AppState>,
    playlist_id: i64,
    track_id: i64,
) -> Result<(), String> {
    state
        .db
        .add_track_to_playlist(playlist_id, track_id)
        .map_err(|error| error.to_string())
}

#[tauri::command]
pub fn library_remove_track_from_playlist(
    state: State<'_, AppState>,
    playlist_id: i64,
    track_id: i64,
) -> Result<(), String> {
    state
        .db
        .remove_track_from_playlist(playlist_id, track_id)
        .map_err(|error| error.to_string())
}

#[tauri::command]
pub fn library_playlist_tracks(
    state: State<'_, AppState>,
    playlist_id: i64,
) -> Result<Vec<Track>, String> {
    state
        .db
        .playlist_tracks(playlist_id)
        .map_err(|error| error.to_string())
}

#[tauri::command]
pub fn library_record_playlist_play(
    state: State<'_, AppState>,
    playlist_id: i64,
) -> Result<(), String> {
    state
        .db
        .record_playlist_play(playlist_id)
        .map_err(|error| error.to_string())
}

#[tauri::command]
pub fn library_track_preferences(
    state: State<'_, AppState>,
) -> Result<Vec<TrackPreference>, String> {
    state
        .db
        .track_preferences()
        .map_err(|error| error.to_string())
}

#[tauri::command]
pub fn library_favorite_tracks(state: State<'_, AppState>) -> Result<Vec<Track>, String> {
    state
        .db
        .favorite_tracks()
        .map_err(|error| error.to_string())
}

#[tauri::command]
pub fn library_set_track_rating(
    state: State<'_, AppState>,
    track_id: i64,
    rating: i64,
) -> Result<(), String> {
    state
        .db
        .set_track_rating(track_id, rating)
        .map_err(|error| error.to_string())
}

#[tauri::command]
pub fn library_set_track_favorite(
    state: State<'_, AppState>,
    track_id: i64,
    favorite: bool,
) -> Result<(), String> {
    state
        .db
        .set_track_favorite(track_id, favorite)
        .map_err(|error| error.to_string())
}

#[tauri::command]
pub fn library_record_track_play(state: State<'_, AppState>, track_id: i64) -> Result<(), String> {
    state
        .db
        .record_track_play(track_id)
        .map_err(|error| error.to_string())
}

#[tauri::command]
pub fn library_record_listened_seconds(
    state: State<'_, AppState>,
    track_id: i64,
    seconds: f64,
) -> Result<(), String> {
    state
        .db
        .record_listened_seconds(track_id, seconds)
        .map_err(|error| error.to_string())
}

#[tauri::command]
pub fn library_listening_stats(state: State<'_, AppState>) -> Result<ListeningStats, String> {
    state
        .db
        .listening_stats()
        .map_err(|error| error.to_string())
}

#[tauri::command]
pub fn library_get_listening_history_status(
    state: State<'_, AppState>,
) -> Result<ListeningHistoryStatus, String> {
    state
        .db
        .listening_history_status()
        .map_err(|error| error.to_string())
}

#[tauri::command]
pub fn library_checkpoint_listening_session(
    state: State<'_, AppState>,
    checkpoint: ListeningSessionCheckpoint,
) -> Result<ListeningCheckpointResult, String> {
    state
        .db
        .checkpoint_listening_session(checkpoint)
        .map_err(|error| error.to_string())
}

#[tauri::command]
pub fn library_listening_stats_dashboard(
    state: State<'_, AppState>,
    range: Option<String>,
    metric: Option<String>,
) -> Result<ListeningStatsDashboard, String> {
    state
        .db
        .listening_stats_dashboard(range, metric)
        .map_err(|error| error.to_string())
}

#[tauri::command]
pub fn library_clear_detailed_listening_history(
    state: State<'_, AppState>,
) -> Result<ListeningHistoryStatus, String> {
    state
        .db
        .clear_detailed_listening_history()
        .map_err(|error| error.to_string())
}

#[tauri::command]
pub fn library_recent_tracks(
    state: State<'_, AppState>,
    limit: Option<i64>,
) -> Result<Vec<RankedTrack>, String> {
    state
        .db
        .recent_tracks(limit.unwrap_or(10))
        .map_err(|error| error.to_string())
}

#[derive(Serialize)]
pub struct LyricsPayload {
    pub embedded: Option<String>,
    pub sidecar: Option<String>,
}

#[tauri::command]
pub fn library_lyrics(_state: State<'_, AppState>, path: String) -> Result<LyricsPayload, String> {
    if crate::library::is_remote_track_path(&path) {
        return Ok(LyricsPayload {
            embedded: None,
            sidecar: None,
        });
    }
    let file = Path::new(&path);
    // A sidecar should still work when the audio file has no readable tag
    // (or no supported metadata at all), so tag errors are not fatal here.
    let embedded = read_tags(file)
        .ok()
        .and_then(|meta| meta.lyrics)
        .and_then(|(_, text)| (!text.trim().is_empty()).then_some(text));
    Ok(LyricsPayload {
        embedded,
        sidecar: read_lrc_sidecar(file),
    })
}

#[derive(Serialize)]
pub struct ArtPayload {
    pub mime: String,
    pub path: String,
}

/// Return artwork for a track as a local file path.
///
/// Prefers the cached artwork file written at scan time (covers embedded art
/// and local cover.jpg / folder.jpg sidecars alike), falling back to re-reading
/// the file's tags and writing them into the art cache.
#[tauri::command]
pub async fn library_track_art(
    state: State<'_, AppState>,
    path: String,
) -> Result<Option<ArtPayload>, String> {
    let db = state.db.clone();
    tauri::async_runtime::spawn_blocking(move || track_art_for_path(&db, &path))
        .await
        .map_err(|error| error.to_string())?
}

fn track_art_for_path(db: &LibraryDb, path: &str) -> Result<Option<ArtPayload>, String> {
    let remote = crate::library::is_remote_track_path(path);
    if let Some(art_path) = db
        .track(path)
        .map_err(|error| error.to_string())?
        .and_then(|track| track.art_path)
    {
        let art_path_buf = Path::new(&art_path);
        if art_path_buf.is_file() {
            let version_marker = format!("-{}.", crate::library::ART_CACHE_VERSION);
            if !remote && !art_path.contains(&version_marker) {
                if let Ok(Some(upgraded)) = db.refresh_art_cache(path) {
                    let upgraded_path = Path::new(&upgraded);
                    return Ok(Some(ArtPayload {
                        mime: art_mime(upgraded_path).to_string(),
                        path: upgraded,
                    }));
                }
            }
            return Ok(Some(ArtPayload {
                mime: art_mime(art_path_buf).to_string(),
                path: art_path,
            }));
        }
    }

    if remote {
        return crate::network::media_server::fetch_art(db, path)
            .map(|art| {
                art.map(|path| ArtPayload {
                    mime: art_mime(Path::new(&path)).to_string(),
                    path,
                })
            })
            .map_err(|error| error.to_string());
    }

    // Cache misses can happen when artwork was added after the initial scan or
    // when the old cache file disappeared. Re-read both embedded tags and
    // local sidecars (cover.jpg/folder.jpg) and write a fresh cache entry.
    let cached = db
        .refresh_art_cache(path)
        .map_err(|error| error.to_string())?;
    Ok(cached.map(|cached_path| ArtPayload {
        mime: art_mime(Path::new(&cached_path)).to_string(),
        path: cached_path,
    }))
}

fn art_mime(path: &Path) -> &'static str {
    match path
        .extension()
        .and_then(|e| e.to_str())
        .unwrap_or("")
        .to_ascii_lowercase()
        .as_str()
    {
        "png" => "image/png",
        "webp" => "image/webp",
        "gif" => "image/gif",
        "bmp" => "image/bmp",
        _ => "image/jpeg",
    }
}

// ---------------------------------------------------------------------------
// App stats (titlebar HUD)
// ---------------------------------------------------------------------------

#[cfg(target_os = "macos")]
mod macos_process {
    use std::ffi::{c_int, c_void};

    const RUSAGE_INFO_V4: c_int = 4;

    // rusage_info_v4: phys_footprint is at byte offset 72 and the struct is
    // 296 bytes in total.
    #[repr(C)]
    struct RusageInfoV4 {
        _head: [u64; 9],
        phys_footprint: u64,
        _tail: [u64; 27],
    }

    unsafe extern "C" {
        fn proc_pid_rusage(pid: c_int, flavor: c_int, buffer: *mut c_void) -> c_int;
        fn responsibility_get_pid_responsible_for_pid(pid: c_int) -> c_int;
    }

    pub fn responsible_pid(pid: u32) -> Option<u32> {
        let result = unsafe { responsibility_get_pid_responsible_for_pid(pid as c_int) };
        (result > 0).then_some(result as u32)
    }

    pub fn phys_footprint(pid: u32) -> Option<u64> {
        let mut info = RusageInfoV4 {
            _head: [0; 9],
            phys_footprint: 0,
            _tail: [0; 27],
        };
        let status = unsafe {
            proc_pid_rusage(
                pid as c_int,
                RUSAGE_INFO_V4,
                &mut info as *mut _ as *mut c_void,
            )
        };
        (status == 0).then_some(info.phys_footprint)
    }
}

#[cfg(target_os = "macos")]
fn platform_memory_bytes(pid: u32) -> Option<u64> {
    macos_process::phys_footprint(pid)
}

#[cfg(target_os = "linux")]
fn platform_memory_bytes(pid: u32) -> Option<u64> {
    // Proportional set size divides shared pages among users instead of
    // counting them once per process (RSS double-counts WebView helpers).
    let content = std::fs::read_to_string(format!("/proc/{pid}/smaps_rollup")).ok()?;
    let kb = content.lines().find_map(|line| {
        line.strip_prefix("Pss:")?
            .split_whitespace()
            .next()?
            .parse::<u64>()
            .ok()
    })?;
    Some(kb * 1024)
}

#[cfg(target_os = "windows")]
fn platform_memory_bytes(pid: u32) -> Option<u64> {
    use windows::Win32::Foundation::CloseHandle;
    use windows::Win32::System::ProcessStatus::{
        GetProcessMemoryInfo, PROCESS_MEMORY_COUNTERS_EX2,
    };
    use windows::Win32::System::Threading::{OpenProcess, PROCESS_QUERY_LIMITED_INFORMATION};

    unsafe {
        let handle = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, false, pid).ok()?;
        let mut counters = PROCESS_MEMORY_COUNTERS_EX2 {
            cb: std::mem::size_of::<PROCESS_MEMORY_COUNTERS_EX2>() as u32,
            ..Default::default()
        };
        let result = GetProcessMemoryInfo(
            handle,
            &mut counters as *mut _ as *mut _,
            std::mem::size_of::<PROCESS_MEMORY_COUNTERS_EX2>() as u32,
        );
        let _ = CloseHandle(handle);
        result.ok()?;
        // Private working set excludes shared pages and matches how Task
        // Manager reports a process's memory.
        Some(counters.PrivateWorkingSetSize as u64)
    }
}

#[cfg(not(any(target_os = "macos", target_os = "linux", target_os = "windows")))]
fn platform_memory_bytes(_pid: u32) -> Option<u64> {
    None
}

fn app_process_ids(s: &System, root_pid: sysinfo::Pid) -> Vec<sysinfo::Pid> {
    #[cfg(target_os = "macos")]
    {
        // WebKit XPC helpers (WebContent/GPU/Networking) are reparented to
        // launchd, so parent PID cannot find them. macOS attributes them to
        // the app through a responsible PID instead.
        let mut owned: Vec<sysinfo::Pid> = s
            .processes()
            .keys()
            .copied()
            .filter(|pid| macos_process::responsible_pid(pid.as_u32()) == Some(root_pid.as_u32()))
            .collect();
        if !owned.contains(&root_pid) {
            owned.push(root_pid);
        }
        owned
    }

    #[cfg(not(target_os = "macos"))]
    {
        use std::collections::{HashMap, HashSet, VecDeque};

        let mut children: HashMap<sysinfo::Pid, Vec<sysinfo::Pid>> = HashMap::new();
        for (pid, process) in s.processes() {
            if let Some(parent) = process.parent() {
                children.entry(parent).or_default().push(*pid);
            }
        }

        let mut owned = Vec::new();
        let mut seen = HashSet::from([root_pid]);
        let mut queue = VecDeque::from([root_pid]);
        while let Some(pid) = queue.pop_front() {
            owned.push(pid);
            if let Some(kids) = children.get(&pid) {
                for &kid in kids {
                    if seen.insert(kid) {
                        queue.push_back(kid);
                    }
                }
            }
        }
        owned
    }
}

#[tauri::command]
pub fn app_stats() -> Result<AppStats, String> {
    let root_pid = get_current_pid().map_err(|error| error.to_string())?;
    let mut s = sys().lock().unwrap();

    s.refresh_cpu_all();
    // Refresh all processes so process trees and CPU deltas (which sysinfo
    // only computes in the all-processes path on Linux) stay complete.
    s.refresh_processes_specifics(
        ProcessesToUpdate::All,
        ProcessRefreshKind::new().with_cpu().with_memory(),
    );

    if s.process(root_pid).is_none() {
        return Err("Could not find the Stars process".to_string());
    }

    let pids = app_process_ids(&s, root_pid);
    let cpu_count = s.cpus().len().max(1) as f32;

    let mut memory_bytes = 0u64;
    let mut cpu_total = 0.0f32;
    let mut processes = Vec::new();
    for pid in pids {
        let Some(process) = s.process(pid) else {
            continue;
        };
        let memory = platform_memory_bytes(pid.as_u32()).unwrap_or_else(|| process.memory());
        memory_bytes += memory;
        cpu_total += process.cpu_usage();

        let name = if pid == root_pid {
            "Stars".to_string()
        } else {
            #[cfg(target_os = "linux")]
            let exe_name = std::fs::read_link(format!("/proc/{}/exe", pid.as_u32()))
                .ok()
                .and_then(|path| {
                    path.file_name()
                        .map(|name| name.to_string_lossy().into_owned())
                });
            #[cfg(not(target_os = "linux"))]
            let exe_name: Option<String> = None;

            exe_name.unwrap_or_else(|| {
                let name = process.name().to_string_lossy().trim().to_string();
                if name.is_empty() {
                    "Unknown".to_string()
                } else {
                    name
                }
            })
        };
        processes.push(AppProcessStat {
            pid: pid.as_u32(),
            name,
            memory_bytes: memory,
        });
    }
    processes.sort_by(|a, b| {
        b.memory_bytes
            .cmp(&a.memory_bytes)
            .then_with(|| a.name.cmp(&b.name))
            .then_with(|| a.pid.cmp(&b.pid))
    });

    // Sysinfo reports one-core percentages (100% per busy core). Windows
    // Task Manager reports a share of all logical cores, so normalize there;
    // macOS Activity Monitor and top on Linux use the per-core scale.
    #[cfg(target_os = "windows")]
    let cpu_percent = (cpu_total / cpu_count).clamp(0.0, 100.0);
    #[cfg(not(target_os = "windows"))]
    let cpu_percent = cpu_total.clamp(0.0, cpu_count * 100.0);

    Ok(AppStats {
        memory_bytes,
        cpu_percent,
        processes,
    })
}

// ---------------------------------------------------------------------------
// Settings (key/value, persisted in the library database)
// ---------------------------------------------------------------------------

// ---------------------------------------------------------------------------
// Discord Rich Presence
// ---------------------------------------------------------------------------

#[tauri::command]
pub fn discord_set_enabled(
    state: State<'_, AppState>,
    enabled: bool,
) -> crate::network::discord::DiscordStatus {
    state.discord.set_enabled(enabled)
}

#[tauri::command]
pub fn discord_get_status(state: State<'_, AppState>) -> crate::network::discord::DiscordStatus {
    state.discord.status()
}

#[tauri::command]
pub fn phone_remote_start(
    app: AppHandle,
    state: State<'_, AppState>,
    port: Option<u16>,
) -> crate::network::remote::PhoneRemoteStatus {
    state.phone_remote.start(app, port)
}

#[tauri::command]
pub fn phone_remote_stop(state: State<'_, AppState>) -> crate::network::remote::PhoneRemoteStatus {
    state.phone_remote.stop()
}

#[tauri::command]
pub fn phone_remote_status(
    state: State<'_, AppState>,
) -> crate::network::remote::PhoneRemoteStatus {
    state.phone_remote.status()
}

#[tauri::command]
pub fn phone_remote_approve(
    state: State<'_, AppState>,
    request_id: String,
) -> crate::network::remote::PhoneRemoteStatus {
    state.phone_remote.approve(&request_id)
}

#[tauri::command]
pub fn phone_remote_deny(
    state: State<'_, AppState>,
    request_id: String,
) -> crate::network::remote::PhoneRemoteStatus {
    state.phone_remote.deny(&request_id)
}

#[tauri::command]
pub fn phone_remote_revoke(
    state: State<'_, AppState>,
    device_id: String,
) -> crate::network::remote::PhoneRemoteStatus {
    state.phone_remote.revoke(&device_id)
}

// ---------------------------------------------------------------------------
// Media servers
// ---------------------------------------------------------------------------

#[tauri::command]
pub fn media_servers_list(state: State<'_, AppState>) -> Result<Vec<MediaServerInfo>, String> {
    state.db.media_servers().map_err(|error| error.to_string())
}

#[tauri::command]
pub async fn media_server_add(
    state: State<'_, AppState>,
    input: MediaServerInput,
) -> Result<MediaServerInfo, String> {
    let db = state.db.clone();
    tauri::async_runtime::spawn_blocking(move || {
        crate::network::media_server::add_server(&db, input)
    })
    .await
    .map_err(|error| error.to_string())?
    .map_err(|error| error.to_string())
}

#[tauri::command]
pub async fn media_server_update(
    state: State<'_, AppState>,
    id: i64,
    input: MediaServerUpdateInput,
) -> Result<MediaServerInfo, String> {
    let db = state.db.clone();
    tauri::async_runtime::spawn_blocking(move || {
        crate::network::media_server::update_server(&db, id, input)
    })
    .await
    .map_err(|error| error.to_string())?
    .map_err(|error| error.to_string())
}

#[tauri::command]
pub async fn media_server_remove(state: State<'_, AppState>, id: i64) -> Result<(), String> {
    let db = state.db.clone();
    tauri::async_runtime::spawn_blocking(move || {
        crate::network::media_server::remove_server(&db, id)
    })
    .await
    .map_err(|error| error.to_string())?
    .map_err(|error| error.to_string())
}

#[tauri::command]
pub async fn media_server_test(state: State<'_, AppState>, id: i64) -> Result<(), String> {
    let db = state.db.clone();
    tauri::async_runtime::spawn_blocking(move || crate::network::media_server::test_server(&db, id))
        .await
        .map_err(|error| error.to_string())?
        .map_err(|error| error.to_string())
}

#[tauri::command]
pub async fn media_server_sync(
    app: AppHandle,
    state: State<'_, AppState>,
    server_id: i64,
) -> Result<MediaServerSyncResult, String> {
    let db = state.db.clone();
    let handle = app.clone();
    tauri::async_runtime::spawn_blocking(move || {
        crate::network::media_server::sync_server(
            &db,
            server_id,
            &|progress: MediaServerSyncProgress| {
                let _ = handle.emit("media-server:sync-progress", &progress);
            },
        )
    })
    .await
    .map_err(|error| error.to_string())?
    .map_err(|error| error.to_string())
}

// ---------------------------------------------------------------------------
// Optional network features (compiled out unless the feature flag is on)
// ---------------------------------------------------------------------------

#[cfg(feature = "scrobbling")]
#[tauri::command]
pub async fn scrobble_submit(
    _state: State<'_, AppState>,
    artist: String,
    track: String,
    album: Option<String>,
    duration: Option<u64>,
) -> Result<(), String> {
    use crate::network::scrobbling::submit;
    submit(artist, track, album, duration)
        .await
        .map_err(|e| e.to_string())
}

#[cfg(not(feature = "scrobbling"))]
#[tauri::command]
pub async fn scrobble_submit(
    _state: State<'_, AppState>,
    _artist: String,
    _track: String,
    _album: Option<String>,
    _duration: Option<u64>,
) -> Result<(), String> {
    Err("scrobbling is disabled (enable the \"scrobbling\" feature and rebuild)".to_string())
}

#[cfg(feature = "lan-playback")]
#[tauri::command]
pub async fn lan_devices(_state: State<'_, AppState>) -> Result<Vec<String>, String> {
    use crate::network::lan::discover;
    discover().await.map_err(|e| e.to_string())
}

#[cfg(not(feature = "lan-playback"))]
#[tauri::command]
pub async fn lan_devices(_state: State<'_, AppState>) -> Result<Vec<String>, String> {
    Err("LAN playback is disabled (enable the \"lan-playback\" feature and rebuild)".to_string())
}
