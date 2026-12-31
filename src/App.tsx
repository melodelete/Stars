import {
  lazy,
  Suspense,
  useEffect,
  useMemo,
  useState,
  type CSSProperties,
} from "react";
import {
  BrowserRouter,
  Routes,
  Route,
  NavLink,
  Link,
  useLocation,
} from "react-router-dom";
import { invoke } from "@tauri-apps/api/core";
import {
  BarChart3,
  BookOpen,
  Clock,
  Grid2X2,
  Heart,
  History,
  ListMusic,
  Minus,
  Network,
  PictureInPicture2,
  Settings as SettingsIconComponent,
  Square,
  X,
} from "lucide-react";
import { useStore } from "./store";
import "./stores/themeStore";
import {
  appStats,
  type AppProcessStat,
  onFlacIntegrityComplete,
  onFlacIntegrityProgress,
  onScanProgress,
  FAVORITES_PLAYLIST_ID,
} from "./lib/api";
import { Home } from "./pages/Home";

const Library = lazy(() =>
  import("./pages/Library").then((module) => ({ default: module.Library })),
);
const Settings = lazy(() =>
  import("./pages/Settings").then((module) => ({ default: module.Settings })),
);
const Playlists = lazy(() =>
  import("./pages/Playlists").then((module) => ({ default: module.Playlists })),
);
const Stats = lazy(() =>
  import("./pages/Stats").then((module) => ({ default: module.Stats })),
);
const Equalizer = lazy(() =>
  import("./pages/Equalizer").then((module) => ({ default: module.Equalizer })),
);
const Graph = lazy(() =>
  import("./pages/Graph").then((module) => ({ default: module.Graph })),
);
import { useGraphStore } from "./stores/graphStore";
import { AnalyzerRack } from "./components/analyzer/AnalyzerRack";
import { ScopePopout } from "./components/analyzer/ScopePopout";
import { MiniPlayer } from "./components/mini/MiniPlayer";
import { NowPlayingBar } from "./components/NowPlayingBar";
import { LyricsPanel } from "./components/player/LyricsPanel";
import { FullscreenMode } from "./components/player/FullscreenMode";
import { MetadataEditorModal } from "./components/metadata/MetadataEditorModal";
import { openMiniPlayer } from "./lib/miniPlayerWindow";
import { useAudioEvents } from "./hooks/useAudioEvents";
import { useCoverArtAccent } from "./hooks/useCoverArtAccent";
import { useDiscordStore } from "./stores/discordStore";
import { usePhoneRemoteStore } from "./stores/phoneRemoteStore";
import { usePhoneRemoteCommands } from "./hooks/usePhoneRemoteCommands";
import { useMediaSession } from "./hooks/useMediaSession";
import { useKeyboardShortcuts } from "./hooks/useKeyboardShortcuts";
import { useAnimatedAppNavigate } from "./hooks/useAnimatedAppNavigate";
import { artworkFileUrl, artworkThumbFileUrl } from "./lib/artwork";
import { useListeningHistory } from "./hooks/useListeningHistory";
import { useVisualizerFrames } from "./hooks/useVisualizerFrames";
import { useMiniPlayerHost } from "./hooks/useMiniPlayerHost";
import { useArtworkImageSrc } from "./hooks/useArtworkImageSrc";
import { useVisualizerStore } from "./stores/visualizerStore";
import { useFullscreenStore } from "./stores/useFullscreenStore";
import { useIntegrityStore } from "./stores/integrityStore";
import { useAudioStore } from "./stores/useAudioStore";
import { SCOPE_KINDS, type ScopeKind } from "./types/visualizer";
import type { NativeDspSettings } from "./types/audio";
import { nativeEqFilterType } from "./types/audio";

const IS_MAC =
  typeof navigator !== "undefined" &&
  /Macintosh|MacIntel|MacPPC|Mac68K/.test(navigator.userAgent);

async function runWindowCommand(
  command: "minimize" | "toggleMaximize" | "close",
) {
  if (typeof window === "undefined" || !("__TAURI_INTERNALS__" in window)) {
    return;
  }
  try {
    const { getCurrentWindow } = await import("@tauri-apps/api/window");
    await getCurrentWindow()[command]();
  } catch (error) {
    console.error("Window command failed", error);
  }
}

function SidebarPlaylistArtwork({ artPath }: { artPath: string }) {
  const artwork = artworkFileUrl(artPath);
  const artworkThumb = artworkThumbFileUrl(artPath);
  const { src, onError } = useArtworkImageSrc(artwork, artworkThumb);
  return (
    <img
      className="sidebar-playlist-art"
      src={src}
      alt=""
      loading="lazy"
      decoding="async"
      onError={onError}
    />
  );
}

function SidebarPlaylistLinks({ disabled }: { disabled: boolean }) {
  const location = useLocation();
  const animatedNavigate = useAnimatedAppNavigate();
  const playlists = useStore((state) => state.playlists);
  const selectedPlaylistId = useStore((state) => state.selectedPlaylistId);
  const loadPlaylistTracks = useStore((state) => state.loadPlaylistTracks);
  const selectedPlaylist = new URLSearchParams(location.search).get("playlist");

  // Favorites is always first. The next two slots are actual playlists the
  // user has played most recently, falling back to any unplayed playlists.
  const recentPlaylists = useMemo(() => {
    const played = playlists
      .filter((playlist) => playlist.id >= 0 && playlist.last_played)
      .sort((a, b) => (b.last_played ?? "").localeCompare(a.last_played ?? ""));
    const unplayed = playlists.filter(
      (playlist) => playlist.id >= 0 && !playlist.last_played,
    );
    return [...played, ...unplayed].slice(0, 2);
  }, [playlists]);

  const links = [
    {
      id: FAVORITES_PLAYLIST_ID,
      label: "Favorites",
      artPath: null,
      icon: <Heart size={18} />,
    },
    ...recentPlaylists.map((playlist, index) => ({
      id: playlist.id,
      label: playlist.name,
      artPath: playlist.art_path,
      icon: index === 0 ? <History size={18} /> : <Clock size={18} />,
    })),
  ];

  return (
    <nav className="sidebar-playlists" aria-label="Playlists">
      {links.map((link) => {
        const active =
          location.pathname === "/playlists" &&
          selectedPlaylist === String(link.id);
        return (
          <NavLink
            key={link.id}
            to={`/playlists?playlist=${link.id}`}
            state={{ fromSidebar: true }}
            onClick={(event) => {
              if (disabled) {
                event.preventDefault();
                return;
              }
              // Force a fresh track list even when the playlist is already
              // selected or the URL would not change. If the store points at
              // another playlist, the URL effect will load it instead.
              if (
                selectedPlaylist === String(link.id) ||
                selectedPlaylistId === link.id
              ) {
                void loadPlaylistTracks(link.id).catch((error: unknown) =>
                  console.error("Could not refresh playlist tracks", error),
                );
              }
              if (location.pathname !== "/playlists") {
                event.preventDefault();
                const target = `/playlists?playlist=${link.id}`;
                void loadPlaylistTracks(link.id)
                  .catch((error: unknown) =>
                    console.error("Could not open playlist", error),
                  )
                  .finally(() => {
                    animatedNavigate(target, { state: { fromSidebar: true } });
                  });
              }
            }}
            className={() =>
              `sidebar-link sidebar-playlist-link${active ? " active" : ""}${disabled ? " disabled" : ""}`
            }
            title={disabled ? "Library scanning in progress" : link.label}
            aria-label={link.label}
            aria-disabled={disabled}
          >
            {link.artPath ? (
              <SidebarPlaylistArtwork artPath={link.artPath} />
            ) : (
              link.icon
            )}
          </NavLink>
        );
      })}
    </nav>
  );
}

export default function App() {
  const params = new URLSearchParams(window.location.search);
  if (params.get("mini") === "1") return <MiniPlayer />;

  const popoutScopeParam = params.get("scope");
  const popoutScope: ScopeKind | null =
    SCOPE_KINDS.find((scope) => scope === popoutScopeParam) ?? null;
  if (popoutScope) return <ScopePopout scope={popoutScope} />;

  return (
    <BrowserRouter>
      <MainApp />
    </BrowserRouter>
  );
}

function MainApp() {
  const animatedNavigate = useAnimatedAppNavigate();
  const setScanProgress = useStore((s) => s.setScanProgress);
  const setFlacIntegrityProgress = useIntegrityStore((s) => s.setProgress);
  const setFlacIntegrityReport = useIntegrityStore((s) => s.setReport);
  const scanProgress = useStore((s) => s.scanProgress);
  const isScanning = !!scanProgress && !scanProgress.finished;
  const fullscreenOpen = useFullscreenStore((store) => store.open);
  const masterEnabled = useVisualizerStore((state) => state.masterEnabled);
  const miniVisualizer = useVisualizerStore((state) => state.miniVisualizer);
  const rackHeight = useVisualizerStore((state) => state.rackHeight);
  const editing = useVisualizerStore((state) => state.editing);
  const toggleEditing = useVisualizerStore((state) => state.toggleEditing);
  const spectrumSettings = useVisualizerStore(
    (state) => state.settingsByScope.spectrum,
  );

  const outputMode = useAudioStore((state) => state.outputMode);
  const eqBands = useAudioStore((state) => state.bands);
  const eqEnabled = useAudioStore((state) => state.enabled);
  const dspLimiterEnabled = useAudioStore((state) => state.dspLimiterEnabled);
  const dspPreampDb = useAudioStore((state) => state.dspPreampDb);
  const spatialEnabled = useAudioStore((state) => state.spatialEnabled);
  const spatialWidth = useAudioStore((state) => state.spatialWidth);
  const spatialCrossfeed = useAudioStore((state) => state.spatialCrossfeed);
  const normalizationEnabled = useAudioStore(
    (state) => state.normalizationEnabled,
  );
  const normalizationMode = useAudioStore((state) => state.normalizationMode);
  const stereoUpmixEnabled = useAudioStore((state) => state.stereoUpmixEnabled);
  const graphEnabled = useGraphStore((state) => state.enabled);
  const [appVisible, setAppVisible] = useState(
    () =>
      typeof document === "undefined" || document.visibilityState !== "hidden",
  );

  useAudioEvents();
  useCoverArtAccent();
  useMediaSession();
  usePhoneRemoteCommands();
  useEffect(() => {
    void useDiscordStore.getState().initialize();
    void usePhoneRemoteStore.getState().initialize();
  }, []);
  useKeyboardShortcuts();
  useListeningHistory();
  useVisualizerFrames();
  useMiniPlayerHost();

  useEffect(() => {
    const updateVisibility = () =>
      setAppVisible(document.visibilityState !== "hidden");
    document.addEventListener("visibilitychange", updateVisibility);
    return () =>
      document.removeEventListener("visibilitychange", updateVisibility);
  }, []);

  useEffect(() => {
    if (!("__TAURI_INTERNALS__" in window)) return;
    void invoke("audio_set_visualizer_settings", {
      settings: {
        // The mini player can show a backdrop analyzer even when the rack is off.
        // Stop producing frames while the main window is hidden unless the
        // separate mini player still needs them.
        enabled: (masterEnabled && appVisible) || miniVisualizer !== "off",
        fft_size: spectrumSettings.fftSize,
        spectrum_smoothing: spectrumSettings.smoothing,
      },
    }).catch((error: unknown) =>
      console.error("Could not configure analyser", error),
    );
  }, [
    appVisible,
    masterEnabled,
    miniVisualizer,
    spectrumSettings.fftSize,
    spectrumSettings.smoothing,
  ]);

  useEffect(() => {
    // Bit-perfect must remain untouched. Every processed path receives the
    // same native DSP settings; Standard keeps app volume in PcmRenderer.
    if (outputMode === "bitperfect" || !("__TAURI_INTERNALS__" in window))
      return;
    const settings: NativeDspSettings = {
      eq_enabled: eqEnabled,
      preamp_db: dspPreampDb,
      limiter_enabled: dspLimiterEnabled,
      bands: eqBands.map((band) => ({
        index: band.index,
        enabled: band.enabled,
        filter_type: nativeEqFilterType(band.filterType),
        frequency: band.frequency,
        gain_db: band.gainDb,
        q: band.q,
      })),
      spatial: {
        enabled: spatialEnabled,
        width: spatialWidth,
        crossfeed: spatialCrossfeed,
      },
      normalization: {
        enabled: normalizationEnabled,
        mode: normalizationMode,
      },
      stereo_upmix: stereoUpmixEnabled,
    };
    void invoke("audio_set_native_dsp_settings", { settings }).catch(
      (error: unknown) =>
        console.error("Could not configure native DSP", error),
    );
  }, [
    dspLimiterEnabled,
    dspPreampDb,
    eqBands,
    eqEnabled,
    normalizationEnabled,
    normalizationMode,
    outputMode,
    spatialEnabled,
    spatialCrossfeed,
    spatialWidth,
    stereoUpmixEnabled,
  ]);

  useEffect(() => {
    let cancelled = false;
    let unsubscribe: (() => void) | undefined;
    void (async () => {
      unsubscribe = await onScanProgress(setScanProgress);
      if (cancelled) unsubscribe();
    })();
    return () => {
      cancelled = true;
      unsubscribe?.();
    };
  }, [setScanProgress]);

  useEffect(() => {
    let cancelled = false;
    let unsubscribeProgress: (() => void) | undefined;
    let unsubscribeComplete: (() => void) | undefined;
    void (async () => {
      [unsubscribeProgress, unsubscribeComplete] = await Promise.all([
        onFlacIntegrityProgress(setFlacIntegrityProgress),
        onFlacIntegrityComplete(setFlacIntegrityReport),
      ]);
      if (cancelled) {
        unsubscribeProgress();
        unsubscribeComplete();
      }
    })();
    return () => {
      cancelled = true;
      unsubscribeProgress?.();
      unsubscribeComplete?.();
    };
  }, [setFlacIntegrityProgress, setFlacIntegrityReport]);

  useEffect(() => {
    const store = useStore.getState();
    void store
      .loadPlaylists()
      .catch((error: unknown) =>
        console.error("Could not load playlists", error),
      );
    void store
      .loadTrackPreferences()
      .catch((error: unknown) =>
        console.error("Could not load track ratings", error),
      );
  }, []);

  const navItems = [
    { id: "home", label: "Home", icon: <Grid2X2 size={18} /> },
    { id: "library", label: "Library", icon: <BookOpen size={18} /> },
    { id: "playlists", label: "Playlists", icon: <ListMusic size={18} /> },
    { id: "stats", label: "Stats", icon: <BarChart3 size={18} /> },
    ...(graphEnabled
      ? [{ id: "graph", label: "Graph", icon: <Network size={18} /> }]
      : []),
  ];

  return (
    <>
      <div
        className={`app-shell${editing ? " is-analyzer-editing" : ""}${fullscreenOpen ? " is-fullscreen-open" : ""}${IS_MAC ? " is-mac" : ""}`}
        style={{ "--analyzer-height": `${rackHeight}px` } as CSSProperties}
      >
        <header className="app-titlebar" data-tauri-drag-region>
          <div className="window-lights" aria-hidden="true">
            <i />
            <i />
            <i />
          </div>
          <Link
            to="/"
            className="titlebar-brand"
            onClick={(event) => {
              if (
                event.button !== 0 ||
                event.metaKey ||
                event.ctrlKey ||
                event.shiftKey ||
                event.altKey
              ) {
                return;
              }
              event.preventDefault();
              animatedNavigate("/");
            }}
          >
            <span className="titlebar-logo" aria-hidden="true" /> Stars
            <span className="titlebar-version"> v0.1.0-beta</span>
          </Link>
          <TitlebarStats />
          <button
            type="button"
            className="titlebar-mini-toggle"
            onClick={() => void openMiniPlayer()}
            title="Open mini player"
            aria-label="Open mini player"
          >
            <PictureInPicture2 size={13} />
          </button>
          {!IS_MAC && (
            <div className="titlebar-window-controls">
              <button
                type="button"
                onClick={() => void runWindowCommand("minimize")}
                title="Minimize"
                aria-label="Minimize"
              >
                <Minus size={14} />
              </button>
              <button
                type="button"
                onClick={() => void runWindowCommand("toggleMaximize")}
                title="Maximize or restore"
                aria-label="Maximize or restore"
              >
                <Square size={11} />
              </button>
              <button
                type="button"
                className="titlebar-window-close"
                onClick={() => void runWindowCommand("close")}
                title="Close"
                aria-label="Close"
              >
                <X size={14} />
              </button>
            </div>
          )}
        </header>

        <div className="app-workspace">
          <aside className="app-sidebar">
            {masterEnabled ? (
              <button
                type="button"
                className={`sidebar-live sidebar-editor-toggle${editing ? " is-editing" : ""}`}
                onClick={toggleEditing}
                aria-pressed={editing}
                aria-label={
                  editing ? "Close scope editor" : "Open scope editor"
                }
                title={editing ? "Close scope editor" : "Open scope editor"}
              >
                <span className="live-dot" aria-hidden="true" />
                <span
                  className={`sidebar-editor-label${editing ? " active" : ""}`}
                >
                  {editing ? "DONE" : "EDIT"}
                </span>
              </button>
            ) : (
              <div
                className="sidebar-live sidebar-editor-toggle sidebar-editor-placeholder"
                aria-hidden="true"
              >
                <span className="live-dot" />
              </div>
            )}
            <nav className="sidebar-nav" aria-label="Main navigation">
              {navItems.map((item) => (
                <NavLink
                  key={item.id}
                  to={item.id === "home" ? "/" : `/${item.id}`}
                  end={item.id === "home"}
                  className={({ isActive }) =>
                    `sidebar-link${isActive ? " active" : ""}${isScanning ? " disabled" : ""}`
                  }
                  title={
                    isScanning ? "Library scanning in progress" : item.label
                  }
                  aria-label={item.label}
                  aria-disabled={isScanning}
                  onClick={(event) => {
                    if (isScanning) {
                      event.preventDefault();
                      return;
                    }
                    if (
                      event.button !== 0 ||
                      event.metaKey ||
                      event.ctrlKey ||
                      event.shiftKey ||
                      event.altKey
                    ) {
                      return;
                    }
                    event.preventDefault();
                    animatedNavigate(item.id === "home" ? "/" : `/${item.id}`);
                  }}
                >
                  {item.icon}
                </NavLink>
              ))}
            </nav>
            <SidebarPlaylistLinks disabled={isScanning} />
            <div className="sidebar-bottom">
              <NavLink
                to="/settings"
                className={`sidebar-link${isScanning ? " disabled" : ""}`}
                title={isScanning ? "Library scanning in progress" : "Settings"}
                aria-label="Settings"
                aria-disabled={isScanning}
                onClick={(event) => {
                  if (isScanning) {
                    event.preventDefault();
                    return;
                  }
                  if (
                    event.button !== 0 ||
                    event.metaKey ||
                    event.ctrlKey ||
                    event.shiftKey ||
                    event.altKey
                  ) {
                    return;
                  }
                  event.preventDefault();
                  animatedNavigate("/settings");
                }}
              >
                <SettingsIconComponent size={17} />
              </NavLink>
            </div>
          </aside>

          <div className="app-content">
            <main className="app-main">
              {masterEnabled && (
                <div className="analyzer-rack-shell">
                  <AnalyzerRack />
                </div>
              )}
              <div className="route-content app-view-transition-surface">
                <Suspense fallback={null}>
                  <Routes>
                    <Route path="/" element={<Home />} />
                    <Route path="/library" element={<Library />} />
                    <Route path="/settings" element={<Settings />} />
                    <Route path="/playlists" element={<Playlists />} />
                    <Route path="/eq" element={<Equalizer />} />
                    <Route path="/stats" element={<Stats />} />
                    <Route path="/graph" element={<Graph />} />
                  </Routes>
                </Suspense>
              </div>
            </main>

            <LyricsPanel />
            <NowPlayingBar />
          </div>
        </div>
      </div>

      <FullscreenMode />
      <MetadataEditorModal />
    </>
  );
}

function formatMemory(bytes: number): string {
  if (bytes < 1024 * 1024) {
    return `${Math.max(1, Math.round(bytes / 1024))}KB`;
  }
  const mb = bytes / (1024 * 1024);
  if (mb >= 1024) return `${(mb / 1024).toFixed(2)}GB`;
  if (mb >= 100) return `${Math.round(mb)}MB`;
  return `${mb.toFixed(1)}MB`;
}

function formatCpu(percent: number): string {
  const value =
    percent < 10 ? Math.round(percent * 10) / 10 : Math.round(percent);
  return `${value}%`;
}

function TitlebarStats() {
  const fullscreenOpen = useFullscreenStore((store) => store.open);
  const [fps, setFps] = useState<number | null>(null);
  const [memBytes, setMemBytes] = useState<number | null>(null);
  const [cpu, setCpu] = useState<number | null>(null);
  const [processes, setProcesses] = useState<AppProcessStat[]>([]);
  const [showDetails, setShowDetails] = useState(false);

  // Live requestAnimationFrame measurement, not the monitor's refresh rate.
  useEffect(() => {
    if (fullscreenOpen) return;
    setFps(null);
    let raf = 0;
    let frames = 0;
    let windowStart: number | null = null;

    const tick = (time: number) => {
      if (windowStart === null) {
        windowStart = time;
        frames = 0;
      } else {
        frames += 1;
        const elapsed = time - windowStart;
        if (elapsed >= 1000) {
          // A gap much longer than a second means the window was suspended,
          // hidden, or resumed from sleep; start a fresh measurement window.
          if (elapsed <= 2000) {
            setFps(Math.round((frames * 1000) / elapsed));
          }
          windowStart = time;
          frames = 0;
        }
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);

    const onVisibilityChange = () => {
      cancelAnimationFrame(raf);
      setFps(null);
      frames = 0;
      windowStart = null;
      if (document.visibilityState === "visible") {
        raf = requestAnimationFrame(tick);
      }
    };
    document.addEventListener("visibilitychange", onVisibilityChange);

    return () => {
      cancelAnimationFrame(raf);
      document.removeEventListener("visibilitychange", onVisibilityChange);
    };
  }, [fullscreenOpen]);

  // Stars and WebView helper CPU/memory, polled from the Rust backend.
  useEffect(() => {
    if (fullscreenOpen) return;
    let cancelled = false;
    let timer = 0;
    const loop = async () => {
      if (cancelled) return;
      const started = performance.now();
      try {
        const stats = await appStats();
        if (!cancelled) {
          setMemBytes(stats.memory_bytes);
          setCpu(stats.cpu_percent);
          setProcesses(stats.processes);
        }
      } catch {
        // backend unavailable; leave previous values
      }
      if (!cancelled) {
        const elapsed = performance.now() - started;
        timer = window.setTimeout(loop, Math.max(0, 1000 - elapsed));
      }
    };
    void loop();
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [fullscreenOpen]);

  if (memBytes === null) return null;
  return (
    <div
      className="titlebar-stats-wrap"
      onMouseEnter={() => setShowDetails(true)}
      onMouseLeave={() => setShowDetails(false)}
    >
      <div className="titlebar-stats">
        <span className="titlebar-stat-label">FPS</span>
        <span className="titlebar-stat-value">{fps ?? "—"}</span>
        <span className="titlebar-stat-label">CPU</span>
        <span className="titlebar-stat-value">
          {cpu === null ? "—" : formatCpu(cpu)}
        </span>
        <span className="titlebar-stat-label">MEM</span>
        <span className="titlebar-stat-value">{formatMemory(memBytes)}</span>
      </div>
      {showDetails && (
        <div className="titlebar-stats-popover" role="tooltip">
          <div className="titlebar-stats-panel">
            <div className="titlebar-stats-panel-head">
              <span>Memory by process</span>
              <span className="titlebar-stats-panel-total">
                {formatMemory(memBytes)}
              </span>
            </div>
            <div className="titlebar-stats-processes">
              {processes.map((process) => (
                <div className="titlebar-stats-process" key={process.pid}>
                  <span
                    className="titlebar-stats-process-name"
                    title={`${process.name} (PID ${process.pid})`}
                  >
                    {process.name}
                  </span>
                  <span className="titlebar-stats-process-pid">
                    #{process.pid}
                  </span>
                  <span className="titlebar-stats-process-mem">
                    {formatMemory(process.memory_bytes)}
                  </span>
                </div>
              ))}
              {processes.length === 0 && (
                <div className="titlebar-stats-empty">
                  No process breakdown available
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
