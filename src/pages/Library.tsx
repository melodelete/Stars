import {
  useEffect,
  useLayoutEffect,
  useState,
  useCallback,
  useMemo,
  useRef,
  type ChangeEvent,
  type CSSProperties,
  type ReactNode,
} from "react";
import {
  Search,
  RefreshCw,
  Music,
  Play,
  Columns3,
  Shuffle,
  ChevronLeft,
  ListPlus,
  Pencil,
  Server,
} from "lucide-react";
import { TrackRow } from "../components/TrackRow";
import { useStore } from "../store";
import { useAudioControls } from "@/hooks/useAudioEvents";
import {
  libraryAlbumTracks,
  libraryArtistTracks,
  libraryArtCachePending,
  mediaServerKey,
  onArtCacheMigrated,
  trackSourceKey,
  trackSourceLabel,
  type Track,
} from "../lib/api";
import { useMediaServerStore } from "../stores/mediaServerStore";
import { toQueueTracks } from "../lib/queue";
import { useNearViewport } from "../hooks/useNearViewport";
import {
  isPersistedRecord,
  loadPersistedUiState,
  normalizePersistedBoolean,
  normalizePersistedEnum,
  savePersistedUiState,
} from "../lib/persistedUiState";
import {
  canUseViewTransitions,
  runViewTransition,
} from "../lib/viewTransitions";
import {
  getLibraryTabTransitionScopeClasses,
  resolveLibraryTabTransitionDirection,
} from "../lib/libraryTabMotion";
import { artworkFileUrl } from "../lib/artwork";
import { ArtworkPreloader } from "../lib/artworkPreload";
import { useLibraryOptimizationPreferences } from "../lib/libraryOptimizations";

function uniqueValues(values: (string | null | undefined)[]): string[] {
  return [
    ...new Set(
      values
        .map((value) => value?.trim())
        .filter((value): value is string => !!value),
    ),
  ];
}

function collectionYears(tracks: Track[]): string | null {
  const years = uniqueValues(tracks.map((track) => track.year))
    .filter((year) => /^\d{4}$/.test(year))
    .sort();
  if (!years.length) return null;
  return years.length > 1 ? `${years[0]}–${years[years.length - 1]}` : years[0];
}

function collectionDuration(tracks: Track[]): string | null {
  const seconds = tracks.reduce(
    (total, track) => total + Math.max(0, track.duration_sec ?? 0),
    0,
  );
  if (seconds < 60) return null;
  const hours = Math.floor(seconds / 3600);
  const minutes = Math.floor((seconds % 3600) / 60);
  if (hours && minutes) return `${hours} hr ${minutes} min`;
  if (hours) return `${hours} hr`;
  return `${minutes} min`;
}

function resizeArtistImage(file: File, maxSize = 512): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () =>
      reject(reader.error ?? new Error("Could not read image"));
    reader.onload = () => {
      const source = String(reader.result);
      const image = new Image();
      image.onerror = () => reject(new Error("Could not decode image"));
      image.onload = () => {
        const scale = Math.min(
          1,
          maxSize / Math.max(1, image.naturalWidth, image.naturalHeight),
        );
        const canvas = document.createElement("canvas");
        canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
        canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
        const context = canvas.getContext("2d");
        if (!context) {
          resolve(source);
          return;
        }
        context.fillStyle = "#0a0c0f";
        context.fillRect(0, 0, canvas.width, canvas.height);
        context.drawImage(image, 0, 0, canvas.width, canvas.height);
        resolve(canvas.toDataURL("image/jpeg", 0.86));
      };
      image.src = source;
    };
    reader.readAsDataURL(file);
  });
}

function LazyCover({
  src,
  onNeed,
  alt = "",
  className,
  fallback,
}: {
  src?: string;
  onNeed?: () => void;
  alt?: string;
  className: string;
  fallback: ReactNode;
}) {
  const onNeedRef = useRef(onNeed);
  onNeedRef.current = onNeed;
  const { ref: containerRef, near: nearViewport } =
    useNearViewport<HTMLDivElement>();

  useEffect(() => {
    if (nearViewport && !src) onNeedRef.current?.();
  }, [nearViewport, src]);

  return (
    <div className="lazy-cover" ref={containerRef}>
      {fallback}
      {src && (
        <img
          src={src}
          alt={alt}
          className={`${className} lazy-cover-image`}
          loading="lazy"
          decoding="async"
        />
      )}
    </div>
  );
}

function cssPixels(value: string): number {
  const parsed = Number.parseFloat(value);
  return Number.isFinite(parsed) ? parsed : 0;
}

function detailCollapseDistance(element: HTMLElement | null): number {
  if (!element) return 74;
  const style = window.getComputedStyle(element);
  const expanded = cssPixels(
    style.getPropertyValue("--library-detail-header-expanded-height"),
  );
  const collapsed = cssPixels(
    style.getPropertyValue("--library-detail-header-collapsed-height"),
  );
  return Math.max(0, (expanded || 132) - (collapsed || 58));
}

const LIBRARY_PREFERENCES_KEY = "stars-library-preferences-v1";
const LIBRARY_SORT_KEYS = ["title", "artist", "album", "duration", "year"] as const;
const LIBRARY_SORT_DIRECTIONS = ["asc", "desc"] as const;

interface LibraryPreferences {
  sourceFilter: string;
  sortBy: string;
  sortDirection: "asc" | "desc";
  visibleColumns: {
    artist: boolean;
    album: boolean;
    codec: boolean;
  };
  showSingles: boolean;
  showCollaborations: boolean;
}

const DEFAULT_LIBRARY_PREFERENCES: LibraryPreferences = {
  sourceFilter: "all",
  sortBy: "title",
  sortDirection: "asc",
  visibleColumns: { artist: true, album: true, codec: true },
  showSingles: true,
  showCollaborations: false,
};

function normalizeLibraryPreferences(value: unknown): LibraryPreferences {
  if (!isPersistedRecord(value)) return DEFAULT_LIBRARY_PREFERENCES;
  const columns = isPersistedRecord(value.visibleColumns)
    ? value.visibleColumns
    : {};
  const sourceFilter =
    typeof value.sourceFilter === "string" && value.sourceFilter.trim()
      ? value.sourceFilter
      : DEFAULT_LIBRARY_PREFERENCES.sourceFilter;
  return {
    sourceFilter,
    sortBy: normalizePersistedEnum(
      value.sortBy,
      LIBRARY_SORT_KEYS,
      DEFAULT_LIBRARY_PREFERENCES.sortBy,
    ),
    sortDirection: normalizePersistedEnum(
      value.sortDirection,
      LIBRARY_SORT_DIRECTIONS,
      DEFAULT_LIBRARY_PREFERENCES.sortDirection,
    ),
    visibleColumns: {
      artist: normalizePersistedBoolean(columns.artist, true),
      album: normalizePersistedBoolean(columns.album, true),
      codec: normalizePersistedBoolean(columns.codec, true),
    },
    showSingles: normalizePersistedBoolean(value.showSingles, true),
    showCollaborations: normalizePersistedBoolean(
      value.showCollaborations,
      false,
    ),
  };
}

function loadLibraryPreferences(): LibraryPreferences {
  return loadPersistedUiState(
    LIBRARY_PREFERENCES_KEY,
    DEFAULT_LIBRARY_PREFERENCES,
    normalizeLibraryPreferences,
  );
}

export function Library() {
  const tracks = useStore((s) => s.tracks);
  const favoriteTracks = useStore((s) => s.favoriteTracks);
  const fetchTracks = useStore((s) => s.fetchTracks);
  const fetchFavoriteTracks = useStore((s) => s.fetchFavoriteTracks);
  const scan = useStore((s) => s.scan);
  const scanProgress = useStore((s) => s.scanProgress);
  const loading = useStore((s) => s.loading);
  const isScanning = !!scanProgress && !scanProgress.finished;
  const libraryView = useStore((s) => s.libraryView);
  // Preserve full LibraryView type to avoid TypeScript control flow narrowing issues
  const libView:
    | "tracks"
    | "artists"
    | "albums"
    | "genres"
    | "years"
    | "folders"
    | "favorites" = libraryView;
  const setLibraryView = useStore((s) => s.setLibraryView);
  const isBrowsingAlbum = useStore((s) => s.isBrowsingAlbum);
  const setIsBrowsingAlbum = useStore((s) => s.setIsBrowsingAlbum);
  const selectedArtist = useStore((s) => s.selectedArtist);
  const setSelectedArtist = useStore((s) => s.setSelectedArtist);
  const libraryAlbums = useStore((s) => s.libraryAlbums);
  const libraryAlbumsLoading = useStore((s) => s.libraryAlbumsLoading);
  const artists = useStore((s) => s.artists);
  const artistArt = useStore((s) => s.artistArt);
  const artistArtOverrides = useStore((s) => s.artistArtOverrides);
  const setArtistArtOverride = useStore((s) => s.setArtistArtOverride);
  const clearArtistArtOverride = useStore((s) => s.clearArtistArtOverride);
  const preloadArtistArt = useStore((s) => s.preloadArtistArt);
  const fetchLibraryAlbums = useStore((s) => s.fetchLibraryAlbums);
  const fetchArtists = useStore((s) => s.fetchArtists);
  const selectedTrack = useStore((s) => s.selectedTrack);
  const playingTrackId = useStore((s) => s.playingTrackId);
  const artCache = useStore((s) => s.artCache);
  const preloadTrackArt = useStore((s) => s.preloadTrackArt);
  const mediaServers = useMediaServerStore((s) => s.servers);
  const loadMediaServers = useMediaServerStore((s) => s.load);
  const { playCollection, queueCollection, addToQueue, setShuffle } =
    useAudioControls();
  const sourceNames = useMemo(
    () =>
      new Map(
        mediaServers.map((server) => [mediaServerKey(server), server.name]),
      ),
    [mediaServers],
  );

  const [initialLibraryPreferences] = useState(loadLibraryPreferences);
  const [sourceFilter, setSourceFilter] = useState(
    initialLibraryPreferences.sourceFilter,
  );
  const [query, setQuery] = useState("");
  const [sortBy, setSortBy] = useState(initialLibraryPreferences.sortBy);
  const [sortDirection, setSortDirection] = useState<"asc" | "desc">(
    initialLibraryPreferences.sortDirection,
  );
  const [columnsOpen, setColumnsOpen] = useState(false);
  const [visibleColumns, setVisibleColumns] = useState(
    initialLibraryPreferences.visibleColumns,
  );
  const [categoryFilter, setCategoryFilter] = useState<string | null>(null);
  const [scanError, setScanError] = useState<string | null>(null);
  const [showSingles, setShowSingles] = useState(
    initialLibraryPreferences.showSingles,
  );
  const [showCollaborations, setShowCollaborations] = useState(
    initialLibraryPreferences.showCollaborations,
  );
  const [mediaServersChecked, setMediaServersChecked] = useState(false);
  const trackListRef = useRef<HTMLDivElement>(null);
  const detailHeaderRef = useRef<HTMLElement>(null);
  const [scrollTop, setScrollTop] = useState(0);
  const [containerHeight, setContainerHeight] = useState(0);
  const [detailCollapsed, setDetailCollapsed] = useState(false);
  const [libraryMotion, setLibraryMotion] = useState<{
    token: number;
    direction: "forward" | "backward";
  }>({ token: 0, direction: "forward" });
  const [queueNotice, setQueueNotice] = useState("");
  const [artistImageMenuOpen, setArtistImageMenuOpen] = useState(false);
  const [artistImageBusy, setArtistImageBusy] = useState(false);
  const artistImageControlRef = useRef<HTMLDivElement>(null);
  const artistImageInputRef = useRef<HTMLInputElement>(null);
  const lastScanRefreshRef = useRef<string | null>(null);
  const viewScrollPositionsRef = useRef<
    Record<
      string,
      { top: number; anchorKey: string | null; anchorTop: number | null }
    >
  >({});
  const pendingScrollRestoreRef = useRef<{
    top: number;
    anchorKey: string | null;
    anchorTop: number | null;
  } | null>(null);
  const detailWasOpenRef = useRef(false);
  const listSortSnapshotRef = useRef<{
    sortBy: typeof sortBy;
    sortDirection: typeof sortDirection;
  } | null>(null);

  useEffect(() => {
    if (trackListRef.current)
      setContainerHeight(trackListRef.current.clientHeight);
  }, []);

  useEffect(() => {
    let cancelled = false;
    void loadMediaServers().finally(() => {
      if (!cancelled) setMediaServersChecked(true);
    });
    return () => {
      cancelled = true;
    };
  }, [loadMediaServers]);

  useEffect(() => {
    if (!mediaServersChecked) return;
    if (
      sourceFilter !== "all" &&
      sourceFilter !== "local" &&
      !sourceNames.has(sourceFilter)
    ) {
      setSourceFilter("all");
    }
  }, [mediaServersChecked, sourceFilter, sourceNames]);

  useEffect(() => {
    if (!queueNotice) return;
    const timer = window.setTimeout(() => setQueueNotice(""), 1800);
    return () => window.clearTimeout(timer);
  }, [queueNotice]);

  useEffect(() => {
    if (!artistImageMenuOpen) return;
    const handlePointerDown = (event: PointerEvent) => {
      if (
        artistImageControlRef.current &&
        !artistImageControlRef.current.contains(event.target as Node)
      ) {
        setArtistImageMenuOpen(false);
      }
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setArtistImageMenuOpen(false);
    };
    window.addEventListener("pointerdown", handlePointerDown);
    window.addEventListener("keydown", handleKeyDown);
    return () => {
      window.removeEventListener("pointerdown", handlePointerDown);
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, [artistImageMenuOpen]);

  const load = useCallback(
    (force = false) => {
      if (libView === "albums")
        void fetchLibraryAlbums(!showSingles, force).catch((error: unknown) =>
          setScanError(error instanceof Error ? error.message : String(error)),
        );
      else if (libView === "artists") void fetchArtists(undefined, force);
      else if (libView === "favorites") void fetchFavoriteTracks();
      // Keep the album's/artist's tracks when a card was opened instead of
      // refetching the whole library over the top of them.
      else if (!isBrowsingAlbum && !selectedArtist) {
        // No artificial cap on library size — fetch every matching track.
        void fetchTracks({
          offset: 0,
          limit: 1000000,
          query: query || undefined,
        });
      }
    },
    [
      libView,
      query,
      selectedArtist,
      fetchLibraryAlbums,
      fetchArtists,
      fetchFavoriteTracks,
      fetchTracks,
      isBrowsingAlbum,
      showSingles,
    ],
  );

  useEffect(() => {
    load();
  }, [load]);

  useEffect(() => {
    // Warm the heavier grid tabs after the initial view settles so switching
    // to Albums does not wait on the first database request.
    const timer = window.setTimeout(() => {
      void fetchLibraryAlbums(!showSingles).catch((error: unknown) =>
        console.error("Could not preload library albums", error),
      );
      void fetchArtists().catch((error: unknown) =>
        console.error("Could not preload library artists", error),
      );
    }, 250);
    return () => window.clearTimeout(timer);
  }, [fetchArtists, fetchLibraryAlbums, showSingles]);

  useEffect(() => {
    if (!scanProgress?.finished) {
      lastScanRefreshRef.current = null;
      return;
    }
    const key = `${scanProgress.total}:${scanProgress.done}`;
    if (lastScanRefreshRef.current === key) return;
    lastScanRefreshRef.current = key;
    load(true);
    if (libView !== "albums") {
      void fetchLibraryAlbums(!showSingles, true).catch((error: unknown) =>
        console.error("Could not refresh library albums", error),
      );
    }
    if (libView !== "artists") {
      void fetchArtists(undefined, true).catch((error: unknown) =>
        console.error("Could not refresh library artists", error),
      );
    }
  }, [
    fetchArtists,
    fetchLibraryAlbums,
    libView,
    load,
    scanProgress?.done,
    scanProgress?.finished,
    scanProgress?.total,
    showSingles,
  ]);

  // Opening an album should show its tracks in disc/track order instead of
  // the default alphabetical sort.
  useEffect(() => {
    if (isBrowsingAlbum) setSortBy("album-order");
  }, [isBrowsingAlbum]);

  const detail = useMemo(() => {
    if (isBrowsingAlbum) {
      const first = tracks[0];
      const title = first?.album || "Unknown Album";
      // Two albums can share a title; prefer the row that matches this
      // album's artist, then fall back to the title-only match.
      const album =
        libraryAlbums.find(
          (entry) =>
            entry.title === title &&
            entry.album_artist === (first?.album_artist ?? null),
        ) ?? libraryAlbums.find((entry) => entry.title === title);
      const credits = uniqueValues(tracks.map((track) => track.artist));
      const subtitle =
        first?.album_artist ||
        (credits.length > 1 ? "Various Artists" : credits[0]) ||
        "Unknown artist";
      const cachedTrack = tracks.find((track) => artCache[track.path]);
      const artwork =
        artworkFileUrl(album?.art_path) ||
        artworkFileUrl(tracks.find((track) => track.art_path)?.art_path) ||
        (album?.track_path ? artCache[album.track_path] : null) ||
        (cachedTrack ? artCache[cachedTrack.path] : null);
      return {
        kind: "album" as const,
        eyebrow: "ALBUM",
        title,
        subtitle,
        meta: [
          collectionYears(tracks),
          `${tracks.length} tracks`,
          collectionDuration(tracks),
        ].filter((part): part is string => !!part),
        artwork,
      };
    }
    if (selectedArtist) {
      const artistAlbums = uniqueValues(
        tracks.map((track) => track.album),
      ).filter((name) => name.toLowerCase() !== "unknown album");
      const artistRecord = artists.find(
        (artist) => artist.name === selectedArtist,
      );
      const cachedTrack = tracks.find((track) => artCache[track.path]);
      return {
        kind: "artist" as const,
        eyebrow: "ARTIST",
        title: selectedArtist,
        subtitle: null,
        meta: [
          artistAlbums.length ? `${artistAlbums.length} albums` : null,
          `${tracks.length} tracks`,
          collectionDuration(tracks),
        ].filter((part): part is string => !!part),
        artwork:
          artistArtOverrides[selectedArtist] ||
          artworkFileUrl(artistRecord?.art_path) ||
          artworkFileUrl(tracks.find((track) => track.art_path)?.art_path) ||
          artistArt[selectedArtist] ||
          (cachedTrack ? artCache[cachedTrack.path] : null),
      };
    }
    return null;
  }, [
    libraryAlbums,
    artCache,
    artistArt,
    artistArtOverrides,
    artists,
    isBrowsingAlbum,
    selectedArtist,
    tracks,
  ]);

  useEffect(() => {
    if (detail) return;
    savePersistedUiState(LIBRARY_PREFERENCES_KEY, {
      sourceFilter,
      sortBy,
      sortDirection,
      visibleColumns,
      showSingles,
      showCollaborations,
    } satisfies LibraryPreferences);
  }, [
    detail,
    showCollaborations,
    showSingles,
    sortBy,
    sortDirection,
    sourceFilter,
    visibleColumns,
  ]);

  useEffect(() => {
    const hasDetail = Boolean(detail);
    const wasDetailOpen = detailWasOpenRef.current;
    detailWasOpenRef.current = hasDetail;

    if (hasDetail) {
      if (!wasDetailOpen) {
        listSortSnapshotRef.current = { sortBy, sortDirection };
      }
      setDetailCollapsed(false);
      setArtistImageMenuOpen(false);
      return;
    }

    if (!hasDetail && wasDetailOpen) {
      const snapshot = listSortSnapshotRef.current;
      listSortSnapshotRef.current = null;
      if (snapshot) {
        setSortBy(snapshot.sortBy);
        setSortDirection(snapshot.sortDirection);
      }
      setDetailCollapsed(false);
      setArtistImageMenuOpen(false);
    }
  }, [detail?.kind, detail?.title]);

  const detailKey = detail ? `${detail.kind}:${detail.title}` : null;

  useLayoutEffect(() => {
    const container = trackListRef.current;
    if (!container) return;
    const pending = pendingScrollRestoreRef.current;
    pendingScrollRestoreRef.current = null;

    // The detail page always opens at the top.
    if (detail) {
      container.scrollTop = 0;
      setScrollTop(0);
      return;
    }

    // No saved spot (e.g. changing tabs): start at the top.
    if (pending === null) {
      container.scrollTop = 0;
      setScrollTop(0);
      return;
    }

    // Restore the exact pixel offset and pin the clicked card to the same
    // viewport offset so layout differences cannot shift where you land.
    let frame = 0;
    let attempts = 0;
    const applyExactScroll = () => {
      container.scrollTop = pending.top;
      let matched = Math.abs(container.scrollTop - pending.top) <= 0.5;
      if (pending.anchorKey && pending.anchorTop !== null) {
        const anchor = Array.from(
          container.querySelectorAll<HTMLElement>("[data-library-item-key]"),
        ).find(
          (element) => element.dataset.libraryItemKey === pending.anchorKey,
        );
        if (anchor) {
          const containerRect = container.getBoundingClientRect();
          const anchorRect = anchor.getBoundingClientRect();
          const currentAnchorTop =
            anchorRect.top - containerRect.top + container.scrollTop;
          const delta = currentAnchorTop - pending.anchorTop;
          if (Math.abs(delta) > 0.5) {
            const maxScroll = Math.max(
              0,
              container.scrollHeight - container.clientHeight,
            );
            container.scrollTop = Math.max(
              0,
              Math.min(maxScroll, container.scrollTop + delta),
            );
          }
          matched = Math.abs(delta) <= 0.5;
        }
      }
      if (!matched && attempts < 8) {
        attempts += 1;
        frame = requestAnimationFrame(applyExactScroll);
        return;
      }
      setScrollTop(container.scrollTop);
    };
    applyExactScroll();
    return () => {
      if (frame) cancelAnimationFrame(frame);
    };
  }, [libView, categoryFilter, detailKey]);

  const viewTransitionsAvailable = canUseViewTransitions();

  const triggerLibraryMotion = (direction: "forward" | "backward") =>
    setLibraryMotion((current) => ({
      token: current.token + 1,
      direction,
    }));

  const runLibraryUpdate = (
    update: () => void,
    scope: "tab" | "context",
    direction: "forward" | "backward",
    scopeClasses?: string[],
  ) => {
    if (viewTransitionsAvailable) {
      const classes =
        scopeClasses ??
        (scope === "tab"
          ? ["library-tab-transition", `library-tab-transition-${direction}`]
          : [`library-context-${direction}`]);
      void runViewTransition(() => {
        triggerLibraryMotion(direction);
        update();
      }, classes);
      return;
    }
    triggerLibraryMotion(direction);
    update();
  };

  const rememberViewScroll = (anchor?: HTMLElement | null) => {
    const container = trackListRef.current;
    if (!container || detail) return;
    let anchorKey: string | null = null;
    let anchorTop: number | null = null;
    const key = anchor?.dataset.libraryItemKey;
    if (anchor && key) {
      const containerRect = container.getBoundingClientRect();
      const anchorRect = anchor.getBoundingClientRect();
      anchorKey = key;
      anchorTop = anchorRect.top - containerRect.top + container.scrollTop;
    }
    viewScrollPositionsRef.current[libView] = {
      top: container.scrollTop,
      anchorKey,
      anchorTop,
    };
  };

  const runPreparedLibraryTransition = (
    prepare: () => Promise<() => void>,
    direction: "forward" | "backward",
  ) => {
    void prepare()
      .then((commit) => {
        const run = () => {
          triggerLibraryMotion(direction);
          commit();
        };
        if (viewTransitionsAvailable) {
          void runViewTransition(run, [`library-context-${direction}`]);
        } else {
          run();
        }
      })
      .catch((error: unknown) => {
        setScanError(error instanceof Error ? error.message : String(error));
      });
  };

  const handleSortKeyClick = (key: string) => {
    if (isScanning) return;
    if (sortBy === key) {
      setSortDirection((direction) => (direction === "asc" ? "desc" : "asc"));
      return;
    }
    setSortBy(key);
    setSortDirection(key === "year" ? "desc" : "asc");
  };

  const closeDetail = () => {
    const targetView = detail?.kind === "album" ? "albums" : "artists";
    const snapshot = listSortSnapshotRef.current;
    listSortSnapshotRef.current = null;
    pendingScrollRestoreRef.current =
      viewScrollPositionsRef.current[targetView] ?? null;
    selectView(targetView, "backward", "context", snapshot);
  };

  const handleDetailPlay = () => {
    const filtered = filterTracksBySource(tracks);
    if (!filtered.length) return;
    setShuffle(false);
    void playCollection(filtered, 0, { shuffleStart: false, shuffle: false });
  };

  const handleDetailShuffle = () => {
    const filtered = filterTracksBySource(tracks);
    if (!filtered.length) return;
    setShuffle(false);
    void playCollection(filtered, 0, { shuffleStart: true, shuffle: true });
  };

  const handleDetailQueue = () => {
    const filtered = filterTracksBySource(tracks);
    if (!filtered.length) return;
    addToQueue(toQueueTracks(filtered));
    setQueueNotice(
      `Added ${tracks.length} track${tracks.length === 1 ? "" : "s"} to queue`,
    );
  };

  const canResetArtistImage =
    detail?.kind === "artist" && !!artistArtOverrides[detail.title];

  const handleArtistImageFile = async (
    event: ChangeEvent<HTMLInputElement>,
  ) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file || detail?.kind !== "artist") return;
    setArtistImageBusy(true);
    try {
      setArtistArtOverride(detail.title, await resizeArtistImage(file));
      setArtistImageMenuOpen(false);
    } catch (error) {
      console.error("Could not set artist image", error);
    } finally {
      setArtistImageBusy(false);
    }
  };

  const handleArtistImageReset = () => {
    if (detail?.kind !== "artist") return;
    clearArtistArtOverride(detail.title);
    setArtistImageMenuOpen(false);
  };

  const handleScan = async () => {
    setScanError(null);
    try {
      await scan();
    } catch (error) {
      setScanError(error instanceof Error ? error.message : String(error));
    }
  };

  const handleLibraryScroll = () => {
    const container = trackListRef.current;
    if (!container) return;
    setScrollTop(container.scrollTop);
    if (!detail) {
      viewScrollPositionsRef.current[libView] = {
        top: container.scrollTop,
        anchorKey: null,
        anchorTop: null,
      };
      return;
    }
    const distance = detailCollapseDistance(detailHeaderRef.current);
    const maxScrollTop = Math.max(
      0,
      container.scrollHeight - container.clientHeight,
    );
    setDetailCollapsed((collapsed) => {
      if (collapsed) return container.scrollTop > 8;
      return container.scrollTop > 40 && maxScrollTop - distance > 8;
    });
  };

  const selectView = (
    view:
      | "tracks"
      | "albums"
      | "artists"
      | "genres"
      | "years"
      | "folders"
      | "favorites",
    direction?: "forward" | "backward",
    scope: "tab" | "context" = "tab",
    restoredSort?: {
      sortBy: typeof sortBy;
      sortDirection: typeof sortDirection;
    } | null,
  ) => {
    if (scope === "tab" && view === libView) return;
    const nextDirection =
      direction ??
      resolveLibraryTabTransitionDirection(libView, view) ??
      "forward";
    runLibraryUpdate(
      () => {
        setLibraryView(view);
        setCategoryFilter(null);
        setSelectedArtist(null);
        if (scope === "tab") {
          setSortBy("title");
          setSortDirection("asc");
        } else if (restoredSort) {
          setSortBy(restoredSort.sortBy);
          setSortDirection(restoredSort.sortDirection);
        }
        setIsBrowsingAlbum(false);
      },
      scope,
      nextDirection,
      scope === "tab"
        ? getLibraryTabTransitionScopeClasses(libView, view)
        : undefined,
    );
  };

  const folderLabel = useCallback(
    (track: Track) => {
      const source = trackSourceKey(track.path);
      if (source !== "local") {
        return sourceNames.get(source) ?? trackSourceLabel(track.path);
      }
      return (
        track.path.replace(/\\/g, "/").split("/").slice(0, -1).pop() || "Music"
      );
    },
    [sourceNames],
  );

  const detailOpen = isBrowsingAlbum || selectedArtist !== null;
  const topLevelTracksRef = useRef<Track[]>(tracks);
  if (!detailOpen) topLevelTracksRef.current = tracks;
  const libraryTracks = detailOpen ? topLevelTracksRef.current : tracks;

  type CategoryGridItem = {
    name: string;
    count: number;
    artworks: string[];
  };
  type CategoryView = "genres" | "years" | "folders";
  const categoriesByView = useMemo(() => {
    const build = (view: CategoryView): CategoryGridItem[] => {
      const categoryKey: (track: Track) => string | null =
        view === "genres"
          ? (track) => track.genre?.trim() || null
          : view === "years"
            ? (track) => track.year?.trim() || null
            : folderLabel;
      type CategoryBucket = {
        count: number;
        artworks: string[];
        albums?: Set<string>;
      };
      const buckets = new Map<string, CategoryBucket>();
      for (const track of libraryTracks) {
        if (
          sourceFilter !== "all" &&
          trackSourceKey(track.path) !== sourceFilter
        ) {
          continue;
        }
        const key = categoryKey(track);
        if (!key) continue;
        let entry = buckets.get(key);
        if (!entry) {
          entry = {
            count: 0,
            artworks: [],
            albums: view === "years" ? new Set<string>() : undefined,
          };
          buckets.set(key, entry);
        }
        entry.count += 1;
        const artUrl = artworkFileUrl(track.art_path);
        if (!artUrl || view === "folders") continue;
        if (view === "years") {
          const albumKey = `${track.album ?? ""}\u0000${track.album_artist ?? ""}`;
          if (
            entry.artworks.length < 4 &&
            entry.albums &&
            !entry.albums.has(albumKey)
          ) {
            entry.albums.add(albumKey);
            entry.artworks.push(artUrl);
          }
        } else if (entry.artworks.length === 0) {
          entry.artworks.push(artUrl);
        }
      }
      const normalizedQuery = query.trim().toLocaleLowerCase();
      const direction = sortDirection === "asc" ? 1 : -1;
      return [...buckets]
        .filter(
          ([name]) =>
            !normalizedQuery ||
            name.toLocaleLowerCase().includes(normalizedQuery),
        )
        .sort(
          ([a], [b]) =>
            direction * a.localeCompare(b, undefined, { numeric: true }),
        )
        .map(([name, entry]) => ({
          name,
          count: entry.count,
          artworks: entry.artworks,
        }));
    };
    return {
      genres: build("genres"),
      years: build("years"),
      folders: build("folders"),
    };
  }, [folderLabel, query, sortDirection, sourceFilter, libraryTracks]);

  const sourcesByAlbum = useMemo(() => {
    const map = new Map<string, Set<string>>();
    for (const track of libraryTracks) {
      if (!track.album) continue;
      const key = `${track.album}\u0000${track.album_artist ?? ""}`;
      const sources = map.get(key) ?? new Set<string>();
      sources.add(trackSourceKey(track.path));
      map.set(key, sources);
    }
    return map;
  }, [libraryTracks]);

  const sourcesByArtist = useMemo(() => {
    const map = new Map<string, Set<string>>();
    for (const track of libraryTracks) {
      const sources = trackSourceKey(track.path);
      for (const name of [track.artist, track.album_artist]) {
        if (!name) continue;
        const set = map.get(name) ?? new Set<string>();
        set.add(sources);
        map.set(name, set);
      }
    }
    return map;
  }, [libraryTracks]);

  const filterTracksBySource = useCallback(
    (list: Track[]) =>
      sourceFilter === "all"
        ? list
        : list.filter((track) => trackSourceKey(track.path) === sourceFilter),
    [sourceFilter],
  );

  // Albums/artists are rendered from these filtered lists so the shared search
  // box and sort control work in every library tab, not just Tracks.
  const shownAlbums = useMemo(() => {
    const normalizedQuery = query.trim().toLocaleLowerCase();
    const direction = sortDirection === "asc" ? 1 : -1;
    return libraryAlbums
      .filter((album) => {
        if (sourceFilter !== "all") {
          const key = `${album.title}\u0000${album.album_artist ?? ""}`;
          const sources = sourcesByAlbum.get(key);
          if (sources && !sources.has(sourceFilter)) return false;
        }
        if (!normalizedQuery) return true;
        return `${album.title} ${album.artist ?? ""}`
          .toLocaleLowerCase()
          .includes(normalizedQuery);
      })
      .sort((a, b) => {
        if (sortBy === "duration")
          return direction * (a.track_count - b.track_count);
        if (sortBy === "year") {
          const yearA = Number.parseInt(a.year ?? "", 10);
          const yearB = Number.parseInt(b.year ?? "", 10);
          const hasA = Number.isFinite(yearA);
          const hasB = Number.isFinite(yearB);
          if (!hasA && !hasB) {
            return a.title.localeCompare(b.title, undefined, {
              numeric: true,
              sensitivity: "base",
            });
          }
          if (!hasA) return 1;
          if (!hasB) return -1;
          if (yearA !== yearB) return direction * (yearA - yearB);
        }
        if (sortBy === "artist") {
          return (
            direction *
            (a.artist ?? "").localeCompare(b.artist ?? "", undefined, {
              numeric: true,
              sensitivity: "base",
            })
          );
        }
        return (
          direction *
          a.title.localeCompare(b.title, undefined, {
            numeric: true,
            sensitivity: "base",
          })
        );
      });
  }, [
    libraryAlbums,
    query,
    sortBy,
    sortDirection,
    sourceFilter,
    sourcesByAlbum,
  ]);

  const shownArtists = useMemo(() => {
    const normalizedQuery = query.trim().toLocaleLowerCase();
    const direction = sortDirection === "asc" ? 1 : -1;
    return artists
      .filter((artist) => {
        if (!showCollaborations && artist.collaboration) return false;
        if (sourceFilter !== "all") {
          const sources = sourcesByArtist.get(artist.name);
          if (sources && !sources.has(sourceFilter)) return false;
        }
        if (!normalizedQuery) return true;
        return artist.name.toLocaleLowerCase().includes(normalizedQuery);
      })
      .sort((a, b) => {
        if (sortBy === "duration")
          return direction * (a.track_count - b.track_count);
        return (
          direction *
          a.name.localeCompare(b.name, undefined, {
            numeric: true,
            sensitivity: "base",
          })
        );
      });
  }, [
    artists,
    query,
    showCollaborations,
    sortBy,
    sortDirection,
    sourceFilter,
    sourcesByArtist,
  ]);

  const shownTracks = useMemo(() => {
    const normalizedQuery = query.trim().toLocaleLowerCase();
    const sourceTracks = libView === "favorites" ? favoriteTracks : tracks;
    return sourceTracks
      .filter((track) => {
        const category =
          libView === "genres"
            ? track.genre || "Unknown genre"
            : libView === "years"
              ? track.year || "Unknown year"
              : libView === "folders"
                ? folderLabel(track)
                : null;
        const matchesSource =
          sourceFilter === "all" || trackSourceKey(track.path) === sourceFilter;
        const matchesCategory = !categoryFilter || category === categoryFilter;
        const text =
          `${track.title ?? ""} ${track.artist ?? ""} ${track.album ?? ""} ${track.genre ?? ""} ${track.path}`.toLocaleLowerCase();
        const matchesQuery = !normalizedQuery || text.includes(normalizedQuery);
        // Only hide tracks explicitly tagged as singles; remote libraries often
        // omit the album track count.
        const isSingle = track.track_total === 1;
        const matchesSinglesFilter = showSingles || !isSingle;
        return (
          matchesSource &&
          matchesCategory &&
          matchesQuery &&
          matchesSinglesFilter
        );
      })
      .sort((a, b) => {
        // Album browse keeps the backend's disc/track/path order.
        if (sortBy === "album-order") return 0;
        const direction = sortDirection === "asc" ? 1 : -1;
        if (sortBy === "duration")
          return direction * ((a.duration_sec ?? 0) - (b.duration_sec ?? 0));
        const aValue =
          sortBy === "artist"
            ? a.artist
            : sortBy === "album"
              ? a.album
              : a.title;
        const bValue =
          sortBy === "artist"
            ? b.artist
            : sortBy === "album"
              ? b.album
              : b.title;
        return (
          direction *
          (aValue ?? "").localeCompare(bValue ?? "", undefined, {
            numeric: true,
            sensitivity: "base",
          })
        );
      });
  }, [
    categoryFilter,
    favoriteTracks,
    folderLabel,
    libView,
    query,
    sortBy,
    sortDirection,
    sourceFilter,
    tracks,
    showSingles,
  ]);

  // Virtualized track list: only rows inside the scroll window (+ buffer) are
  // mounted, so artwork IPC and DOM work scale with what's visible, not library size.
  const { preloadArtwork, keepSectionsLoaded } =
    useLibraryOptimizationPreferences();
  const [artCacheReady, setArtCacheReady] = useState(false);
  const artworkPreloaderRef = useRef<ArtworkPreloader | null>(null);
  useEffect(() => {
    if (!preloadArtwork || !artCacheReady) {
      artworkPreloaderRef.current?.dispose();
      artworkPreloaderRef.current = null;
      return;
    }
    const previous = artworkPreloaderRef.current;
    const preloader =
      previous && !previous.isDisposed ? previous : new ArtworkPreloader();
    artworkPreloaderRef.current = preloader;
    const urls = new Set<string>();
    const add = (url: string | null | undefined) => {
      if (url && !url.startsWith("data:")) urls.add(url);
    };
    for (const album of libraryAlbums) add(artworkFileUrl(album.art_path));
    for (const artist of artists) add(artworkFileUrl(artist.art_path));
    for (const url of Object.values(artistArt)) add(url);
    for (const track of libraryTracks) add(artworkFileUrl(track.art_path));
    for (const track of tracks) add(artworkFileUrl(track.art_path));
    for (const track of favoriteTracks) add(artworkFileUrl(track.art_path));
    preloader.enqueue(urls);
  }, [
    artCacheReady,
    artists,
    artistArt,
    favoriteTracks,
    libraryAlbums,
    libraryTracks,
    preloadArtwork,
    tracks,
  ]);

  useEffect(
    () => () => {
      artworkPreloaderRef.current?.dispose();
      artworkPreloaderRef.current = null;
    },
    [],
  );

  useEffect(() => {
    let disposed = false;
    let unlisten: (() => void) | undefined;
    const refreshMigratedArt = async () => {
      await Promise.allSettled([
        fetchLibraryAlbums(!showSingles, true),
        fetchArtists(undefined, true),
        fetchTracks({
          offset: 0,
          limit: 1000000,
          query: query || undefined,
          force: true,
        }),
      ]);
      if (!disposed) setArtCacheReady(true);
    };
    void (async () => {
      const stop = await onArtCacheMigrated((count) => {
        if (disposed) return;
        if (count > 0) {
          void refreshMigratedArt();
        } else {
          setArtCacheReady(true);
        }
      });
      if (disposed) {
        stop();
        return;
      }
      unlisten = stop;
      try {
        const pending = await libraryArtCachePending();
        if (!pending && !disposed) setArtCacheReady(true);
      } catch {
        if (!disposed) setArtCacheReady(true);
      }
    })();
    return () => {
      disposed = true;
      unlisten?.();
    };
  }, [
    fetchArtists,
    fetchLibraryAlbums,
    fetchTracks,
    query,
    showSingles,
  ]);

  const ROW_HEIGHT = 50;
  const BUFFER = 6;

  const visibleRange = useMemo(() => {
    const start = Math.max(0, Math.floor(scrollTop / ROW_HEIGHT) - BUFFER);
    const end = Math.min(
      shownTracks.length,
      Math.ceil((scrollTop + containerHeight) / ROW_HEIGHT) + BUFFER,
    );
    return { start, end };
  }, [scrollTop, containerHeight, shownTracks.length]);

  const visibleTracks = shownTracks.slice(visibleRange.start, visibleRange.end);

  const selectFirstTrack = () => {
    if (libraryView === "tracks" || libraryView === "favorites") {
      if (shownTracks.length) void playCollection(shownTracks, 0);
      return;
    }
    if (libraryView === "albums" && shownAlbums.length > 0) {
      const firstAlbum = shownAlbums[0];
      // Titles can repeat across artists, so disambiguate when the album has
      // an album artist. Compilations intentionally pass none.
      void libraryAlbumTracks(
        firstAlbum.title,
        firstAlbum.album_artist ?? undefined,
      ).then((tracks) => playCollection(filterTracksBySource(tracks), 0));
      return;
    }
    if (libraryView === "artists" && shownArtists.length > 0) {
      const firstArtist = shownArtists[0];
      void libraryArtistTracks(firstArtist.name).then((tracks) =>
        playCollection(filterTracksBySource(tracks), 0),
      );
    }
  };

  const isCategoryView =
    libView === "genres" || libView === "years" || libView === "folders";
  const isBrowsingCategories = isCategoryView && categoryFilter === null;
  const activeCategories: CategoryGridItem[] = isCategoryView
    ? categoriesByView[libView]
    : [];
  const trackGridTemplate = useMemo(
    () =>
      [
        "minmax(235px, 1.55fr)",
        ...(visibleColumns.artist ? ["minmax(120px, 1fr)"] : []),
        ...(visibleColumns.album ? ["minmax(120px, 0.95fr)"] : []),
        ...(visibleColumns.codec ? ["minmax(66px, 0.4fr)"] : []),
        "minmax(132px, 0.6fr)",
      ].join(" "),
    [visibleColumns],
  );

  const categoryPanels = useMemo(
    () => (
      (["genres", "years", "folders"] as const).map((view) => (
            <div
              key={view}
              className="library-panel"
              hidden={
                detail !== null ||
                libView !== view ||
                categoryFilter !== null
              }
            >
              <div className="category-grid">
                {categoriesByView[view].map(({ name, count, artworks }) => (
                <button
                  key={name}
                  onClick={
                    isScanning
                      ? undefined
                      : () =>
                          runLibraryUpdate(
                            () => setCategoryFilter(name),
                            "context",
                            "forward",
                          )
                  }
                  disabled={isScanning}
                  aria-disabled={isScanning}
                  title={
                    isScanning ? "Library scanning in progress" : undefined
                  }
                  className={`category-card${artworks.length > 0 ? " has-art" : ""}${
                    view === "years" ? " is-year" : ""
                  }${isScanning ? " disabled" : ""}`}
                >
                  {artworks.length > 0 && (
                    <span
                      className={`category-art${
                        view === "years" && artworks.length > 1
                          ? " is-mosaic"
                          : ""
                      }`}
                      aria-hidden="true"
                    >
                      {artworks.map((artUrl) => (
                        <img
                          key={artUrl}
                          src={artUrl}
                          alt=""
                          loading="lazy"
                          decoding="async"
                        />
                      ))}
                    </span>
                  )}
                  <span className="category-copy">
                    <span>{name}</span>
                    <small>
                      {count} {count === 1 ? "track" : "tracks"}
                    </small>
                  </span>
                </button>
                ))}
              </div>
            </div>
          ))
    ),
    [categoriesByView, categoryFilter, detail, isScanning, libView],
  );

  const albumPanel = useMemo(
    () => (
      <div
            className="library-panel"
            hidden={detail !== null || libView !== "albums"}
          >
          {libraryAlbumsLoading &&
            libraryAlbums.length === 0 && (
              <div
                className="album-grid album-grid-skeleton"
                aria-label="Loading albums"
              >
                {Array.from({ length: 12 }).map((_, index) => (
                  <div className="album-card album-card-skeleton" key={index}>
                    <div className="album-skeleton-art" />
                    <div className="album-skeleton-line" />
                    <div className="album-skeleton-line short" />
                  </div>
                ))}
              </div>
            )}

          {shownAlbums.length > 0 && (
            <div className="album-grid">
              {shownAlbums.map((album) => {
                const artUrl =
                  artworkFileUrl(album.art_path) ??
                  (album.track_path ? artCache[album.track_path] : undefined) ??
                  undefined;
                const needsPreload = !artUrl && !!album.track_path;
                return (
                  <div
                    key={album.id}
                    data-library-item-key={`album:${JSON.stringify([album.title, album.album_artist ?? null])}`}
                    className={`album-card${isScanning ? " disabled" : ""}`}
                    onClick={
                      isScanning
                        ? undefined
                        : (event) => {
                            rememberViewScroll(event.currentTarget);
                            runPreparedLibraryTransition(async () => {
                              const albumTracks = await libraryAlbumTracks(
                                album.title,
                                album.album_artist ?? undefined,
                              );
                              return () => {
                                useStore.setState({
                                  tracks: albumTracks,
                                  libraryView: "tracks",
                                  isBrowsingAlbum: true,
                                  selectedArtist: null,
                                });
                                queueCollection(
                                  filterTracksBySource(albumTracks),
                                );
                              };
                            }, "forward");
                          }
                    }
                  >
                    <LazyCover
                      src={artUrl}
                      onNeed={
                        needsPreload
                          ? () => preloadTrackArt(album.track_path!)
                          : undefined
                      }
                      className="album-art"
                      fallback={
                        <div
                          className="album-art-empty album-art-initial"
                          aria-hidden="true"
                        >
                          <span className="album-art-initial-letter">
                            {album.title.trim().charAt(0).toUpperCase() || "♫"}
                          </span>
                        </div>
                      }
                    />
                    <strong>{album.title}</strong>
                    <span>
                      {album.artist || "Unknown artist"} · {album.track_count}{" "}
                      tracks
                    </span>
                    {album.track_path && (
                      <button
                        className="album-play-button"
                        onClick={(e) => {
                          e.stopPropagation();
                          if (isScanning) return;
                          void libraryAlbumTracks(
                            album.title,
                            album.album_artist ?? undefined,
                          ).then((tracks) =>
                            playCollection(filterTracksBySource(tracks)),
                          );
                        }}
                        disabled={isScanning}
                        aria-label={`Play ${album.title}`}
                        title={
                          isScanning
                            ? "Library scanning in progress"
                            : `Play ${album.title}`
                        }
                      >
                        <Play size={14} fill="currentColor" />
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
          )}

          </div>
    ),
    [
      artCache,
      detail,
      isScanning,
      libView,
      libraryAlbums.length,
      libraryAlbumsLoading,
      preloadTrackArt,
      shownAlbums,
      sourceFilter,
    ],
  );

  const artistPanel = useMemo(
    () => (
      <div
            className="library-panel"
            hidden={detail !== null || libView !== "artists"}
          >
          {shownArtists.length > 0 && (
            <div className="album-grid artist-grid">
              {shownArtists.map((artist) => {
                const artUrl =
                  artistArtOverrides[artist.name] ||
                  artworkFileUrl(artist.art_path) ||
                  artistArt[artist.name];
                const needsPreload =
                  !artUrl && !artistArtOverrides[artist.name];
                return (
                  <div
                    key={artist.name}
                    data-library-item-key={`artist:${artist.name}`}
                    className={`album-card artist-card${isScanning ? " disabled" : ""}`}
                    onClick={
                      isScanning
                        ? undefined
                        : (event) => {
                            rememberViewScroll(event.currentTarget);
                            runPreparedLibraryTransition(async () => {
                              const artistTracks = await libraryArtistTracks(
                                artist.name,
                              );
                              return () => {
                                useStore.setState({
                                  tracks: artistTracks,
                                  libraryView: "tracks",
                                  selectedArtist: artist.name,
                                  isBrowsingAlbum: false,
                                });
                                queueCollection(
                                  filterTracksBySource(artistTracks),
                                );
                              };
                            }, "forward");
                          }
                    }
                  >
                    <LazyCover
                      src={artUrl}
                      onNeed={
                        needsPreload
                          ? () => preloadArtistArt(artist.name)
                          : undefined
                      }
                      className="album-art"
                      fallback={
                        <div
                          className="album-art-empty album-art-initial"
                          aria-hidden="true"
                        >
                          <span className="album-art-initial-letter">
                            {artist.name.trim().charAt(0).toUpperCase() || "♫"}
                          </span>
                        </div>
                      }
                    />
                    <strong>{artist.name}</strong>
                    <span>{artist.track_count} tracks</span>
                    <button
                      className="album-play-button"
                      onClick={(e) => {
                        e.stopPropagation();
                        if (isScanning) return;
                        void libraryArtistTracks(artist.name).then((tracks) =>
                          playCollection(filterTracksBySource(tracks)),
                        );
                      }}
                      disabled={isScanning}
                      aria-label={`Play ${artist.name}`}
                      title={
                        isScanning
                          ? "Library scanning in progress"
                          : `Play ${artist.name}`
                      }
                    >
                      <Play size={14} fill="currentColor" />
                    </button>
                  </div>
                );
              })}
            </div>
          )}

          </div>
    ),
    [
      artistArt,
      artistArtOverrides,
      detail,
      isScanning,
      libView,
      preloadArtistArt,
      shownArtists,
      sourceFilter,
    ],
  );


  return (
    <div
      className={`library-page${viewTransitionsAvailable ? "" : " library-fallback-motion"}`}
    >
      {detail && (
        <div
          className="library-detail-toolbar"
          key={`toolbar-${detail.kind}-${detail.title}`}
        >
          <div className="library-detail-toolbar-left">
            <button
              type="button"
              className="library-detail-back"
              onClick={closeDetail}
              disabled={isScanning}
              aria-label={`Back to ${detail.kind === "album" ? "albums" : "artists"}`}
              title={
                isScanning
                  ? "Library scanning in progress"
                  : `Back to ${detail.kind === "album" ? "albums" : "artists"}`
              }
            >
              <ChevronLeft size={15} />
            </button>
            <div
              className="library-detail-breadcrumb"
              aria-label={`Library, ${detail.eyebrow.toLowerCase()} detail`}
            >
              <span>Library</span>
              <span className="library-detail-breadcrumb-separator">/</span>
              <span>{detail.eyebrow}</span>
            </div>
          </div>
          <div className="library-detail-toolbar-right">
            <div className="library-search">
              <Search size={13} />
              <input
                data-shortcut-search="true"
                placeholder="Search tracks..."
                value={query}
                onChange={(event) =>
                  !isScanning && setQuery(event.target.value)
                }
                onKeyDown={(event) =>
                  event.key === "Enter" && !isScanning && load()
                }
                disabled={isScanning}
                aria-label="Search tracks"
              />
            </div>
            <button
              type="button"
              onClick={handleScan}
              className="library-action"
              disabled={isScanning}
              title={
                isScanning
                  ? "Refreshing library"
                  : "Refresh library and metadata"
              }
            >
              <RefreshCw
                size={14}
                className={isScanning ? "animate-spin" : ""}
              />
            </button>
          </div>
        </div>
      )}
      {detail ? (
        <header
          ref={detailHeaderRef}
          key={`header-${detail.kind}-${detail.title}`}
          className={`library-detail-header${detailCollapsed ? " is-collapsed" : ""}`}
          style={
            {
              "--library-detail-art": detail.artwork
                ? `url("${detail.artwork}")`
                : "none",
            } as CSSProperties
          }
        >
          {detail.artwork && (
            <div className="library-detail-hero-backdrop" aria-hidden="true" />
          )}
          {detail.kind === "artist" ? (
            <div
              className="library-detail-artwork-control"
              ref={artistImageControlRef}
            >
              <div
                className={`library-detail-artwork is-artist${detail.artwork ? " is-image" : ""}`}
              >
                {detail.artwork ? (
                  <img src={detail.artwork} alt="" />
                ) : (
                  detail.title.charAt(0).toUpperCase()
                )}
              </div>
              <button
                type="button"
                className="library-detail-artist-edit"
                onClick={() => setArtistImageMenuOpen((open) => !open)}
                disabled={artistImageBusy || isScanning}
                aria-haspopup="menu"
                aria-expanded={artistImageMenuOpen}
                aria-label="Edit artist image"
                title="Edit artist image"
              >
                <Pencil size={11} />
              </button>
              {artistImageMenuOpen && (
                <div className="library-detail-artist-image-menu" role="menu">
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => artistImageInputRef.current?.click()}
                    disabled={artistImageBusy}
                  >
                    Change image
                  </button>
                  <button
                    type="button"
                    role="menuitem"
                    onClick={handleArtistImageReset}
                    disabled={artistImageBusy || !canResetArtistImage}
                  >
                    Reset image
                  </button>
                </div>
              )}
              <input
                ref={artistImageInputRef}
                type="file"
                accept="image/png,image/jpeg,image/webp,image/gif,image/bmp"
                onChange={(event) => void handleArtistImageFile(event)}
                hidden
              />
            </div>
          ) : (
            <div
              className={`library-detail-artwork${detail.artwork ? " is-image" : ""}`}
            >
              {detail.artwork ? <img src={detail.artwork} alt="" /> : "♫"}
            </div>
          )}
          <div className="library-detail-copy">
            <div className="library-detail-eyebrow-row">
              <span className="library-detail-eyebrow">{detail.eyebrow}</span>
            </div>
            <h2 title={detail.title}>{detail.title}</h2>
            <div className="library-detail-meta-row">
              <span className="library-detail-meta">
                {detail.subtitle && (
                  <>
                    {detail.subtitle !== "Various Artists" ? (
                      <button
                        type="button"
                        className="artist-name-link-inline"
                        onClick={() =>
                          runPreparedLibraryTransition(async () => {
                            const artistTracks = await libraryArtistTracks(
                              detail.subtitle!,
                            );
                            return () => {
                              useStore.setState({
                                tracks: artistTracks,
                                libraryView: "tracks",
                                selectedArtist: detail.subtitle!,
                                isBrowsingAlbum: false,
                              });
                            };
                          }, "forward")
                        }
                      >
                        {detail.subtitle}
                      </button>
                    ) : (
                      detail.subtitle
                    )}
                    {" · "}
                  </>
                )}
                {detail.meta.join(" · ")}
              </span>
            </div>
          </div>
          <div className="library-detail-header-actions">
            <button
              type="button"
              className="library-detail-action is-play"
              onClick={handleDetailPlay}
              disabled={!tracks.length || isScanning}
              title={
                isScanning
                  ? "Library scanning in progress"
                  : `Play ${detail.title}`
              }
            >
              <Play size={14} fill="currentColor" />
              <span>Play</span>
            </button>
            <button
              type="button"
              className="library-detail-action"
              onClick={handleDetailShuffle}
              disabled={!tracks.length || isScanning}
              title="Shuffle and play"
            >
              <Shuffle size={14} />
              <span>Shuffle</span>
            </button>
            <button
              type="button"
              className="library-detail-action"
              onClick={handleDetailQueue}
              disabled={!tracks.length || isScanning}
              title="Add all tracks to queue"
            >
              <ListPlus size={14} />
              <span>Queue</span>
            </button>
          </div>
          {queueNotice && (
            <span className="library-detail-notice" role="status">
              {queueNotice}
            </span>
          )}
        </header>
      ) : (
        <header className="library-heading">
          <div className="library-tabs">
            <span className="library-heading-label">LIBRARY</span>
            {(
              [
                "tracks",
                "albums",
                "artists",
                "genres",
                "years",
                "folders",
              ] as const
            ).map((view) => (
              <button
                key={view}
                className={`library-tab${libView === view ? " active" : ""}${isScanning ? " disabled" : ""}`}
                onClick={isScanning ? undefined : () => selectView(view)}
                disabled={isScanning}
                title={isScanning ? "Library scanning in progress" : undefined}
                aria-disabled={isScanning}
              >
                {view.toUpperCase()}
              </button>
            ))}
            <span className="library-count">
              {libView === "albums"
                ? `${shownAlbums.length} albums`
                : libView === "artists"
                  ? `${shownArtists.length} artists`
                  : `${shownTracks.length} tracks`}
            </span>
          </div>
          <div className="library-actions">
            {mediaServers.length > 0 && (
              <label className="library-sort library-source-filter">
                <Server size={12} />
                <span>Source:</span>
                <select
                  value={sourceFilter}
                  onChange={(event) => setSourceFilter(event.target.value)}
                  disabled={isScanning}
                  aria-label="Filter by source"
                >
                  <option value="all">All</option>
                  <option value="local">Local</option>
                  {mediaServers.map((server) => (
                    <option
                      key={mediaServerKey(server)}
                      value={mediaServerKey(server)}
                    >
                      {server.name}
                    </option>
                  ))}
                </select>
              </label>
            )}
            {(libraryView === "tracks" || libraryView === "favorites") && (
              <>
                <div
                  className="library-sort-segmented"
                  role="group"
                  aria-label="Sort tracks"
                >
                  {[
                    { key: "title", label: "Title" },
                    { key: "artist", label: "Artist" },
                    { key: "album", label: "Album" },
                    { key: "duration", label: "Length" },
                  ].map((option) => {
                    const active = sortBy === option.key;
                    return (
                      <button
                        key={option.key}
                        type="button"
                        className={`library-segment-btn${active ? " active" : ""}`}
                        onClick={() => handleSortKeyClick(option.key)}
                        disabled={isScanning}
                        aria-pressed={active}
                        aria-label={`Sort by ${option.label}${active ? `, ${sortDirection === "asc" ? "ascending" : "descending"}` : ""}`}
                      >
                        <span>{option.label}</span>
                        {active && (
                          <span className="library-sort-arrow" aria-hidden="true">
                            {sortDirection === "asc" ? "↓" : "↑"}
                          </span>
                        )}
                      </button>
                    );
                  })}
                </div>
                <div className="columns-control">
                  <button
                    type="button"
                    className={`library-tool-button${columnsOpen ? " active" : ""}${isScanning ? " disabled" : ""}`}
                    onClick={
                      isScanning
                        ? undefined
                        : () => setColumnsOpen(!columnsOpen)
                    }
                    disabled={isScanning}
                    aria-disabled={isScanning}
                    title={
                      isScanning ? "Library scanning in progress" : undefined
                    }
                  >
                    <Columns3 size={13} />
                    <span>Columns</span>
                  </button>
                  {!isScanning && columnsOpen && (
                    <div className="columns-menu">
                      {(
                        Object.keys(
                          visibleColumns,
                        ) as (keyof typeof visibleColumns)[]
                      ).map((column) => (
                        <label key={column}>
                          <input
                            type="checkbox"
                            checked={visibleColumns[column]}
                            onChange={(event) =>
                              setVisibleColumns({
                                ...visibleColumns,
                                [column]: event.target.checked,
                              })
                            }
                          />
                          {column.toUpperCase()}
                        </label>
                      ))}
                    </div>
                  )}
                </div>
                {libView === "folders" && (
                  <button
                    type="button"
                    className={`library-filter-toggle${showSingles ? " active" : ""}`}
                    onClick={
                      isScanning
                        ? undefined
                        : () => setShowSingles(!showSingles)
                    }
                    disabled={isScanning}
                    aria-disabled={isScanning}
                    aria-pressed={showSingles}
                    title={
                      isScanning
                        ? "Library scanning in progress"
                        : showSingles
                          ? "Hide singles"
                          : "Show singles"
                    }
                  >
                    Singles
                  </button>
                )}
                <button
                  type="button"
                  className="library-play-action"
                  onClick={isScanning ? undefined : () => selectFirstTrack()}
                  disabled={isScanning || !shownTracks.length}
                  aria-disabled={isScanning || !shownTracks.length}
                  title={
                    isScanning
                      ? "Library scanning in progress"
                      : "Play all shown tracks"
                  }
                >
                  <Play size={12} fill="currentColor" />
                  <span>PLAY</span>
                </button>
              </>
            )}
            {(libraryView === "albums" || libraryView === "artists") && (
              <>
                {libView === "artists" && (
                  <button
                    type="button"
                    className={`library-filter-toggle${showCollaborations ? " active" : ""}`}
                    onClick={
                      isScanning
                        ? undefined
                        : () => setShowCollaborations(!showCollaborations)
                    }
                    disabled={isScanning}
                    aria-disabled={isScanning}
                    aria-pressed={showCollaborations}
                    title={
                      isScanning
                        ? "Library scanning in progress"
                        : showCollaborations
                          ? "Hide collaborations"
                          : "Show collaborations"
                    }
                  >
                    Collaborations
                  </button>
                )}
                {libView === "albums" && (
                  <button
                    type="button"
                    className={`library-filter-toggle${showSingles ? " active" : ""}`}
                    onClick={
                      isScanning
                        ? undefined
                        : () => setShowSingles(!showSingles)
                    }
                    disabled={isScanning}
                    aria-disabled={isScanning}
                    aria-pressed={showSingles}
                    title={
                      isScanning
                        ? "Library scanning in progress"
                        : showSingles
                          ? "Hide singles"
                          : "Show singles"
                    }
                  >
                    Singles
                  </button>
                )}
                <div
                  className="library-sort-segmented"
                  role="group"
                  aria-label={`Sort ${libView}`}
                >
                  {(libView === "albums"
                    ? [
                        { key: "title", label: "Title" },
                        { key: "artist", label: "Artist" },
                        { key: "year", label: "Year" },
                      ]
                    : [
                        { key: "title", label: "Artist" },
                        { key: "duration", label: "Tracks" },
                      ]
                  ).map((option) => {
                    const active = sortBy === option.key;
                    return (
                      <button
                        key={option.key}
                        type="button"
                        className={`library-segment-btn${active ? " active" : ""}`}
                        onClick={() => handleSortKeyClick(option.key)}
                        disabled={isScanning}
                        aria-pressed={active}
                        aria-label={`Sort by ${option.label}${active ? `, ${sortDirection === "asc" ? "ascending" : "descending"}` : ""}`}
                      >
                        <span>{option.label}</span>
                        {active && (
                          <span className="library-sort-arrow" aria-hidden="true">
                            {sortDirection === "asc" ? "↓" : "↑"}
                          </span>
                        )}
                      </button>
                    );
                  })}
                </div>
                <button
                  type="button"
                  className="library-play-action"
                  onClick={isScanning ? undefined : () => selectFirstTrack()}
                  disabled={
                    isScanning ||
                    (libraryView === "albums"
                      ? shownAlbums.length === 0
                      : shownArtists.length === 0)
                  }
                  aria-disabled={
                    isScanning ||
                    (libraryView === "albums"
                      ? shownAlbums.length === 0
                      : shownArtists.length === 0)
                  }
                  title={
                    isScanning
                      ? "Library scanning in progress"
                      : "Play all shown items"
                  }
                >
                  <Play size={12} fill="currentColor" />
                  <span>PLAY</span>
                </button>
              </>
            )}
            <div className="library-search">
              <Search size={13} />
              <input
                data-shortcut-search="true"
                placeholder={`Search ${libView}...`}
                value={query}
                onChange={(e) => !isScanning && setQuery(e.target.value)}
                onKeyDown={(e) => e.key === "Enter" && !isScanning && load()}
                disabled={isScanning}
                aria-disabled={isScanning}
                title={isScanning ? "Library scanning in progress" : undefined}
              />
            </div>
            <button
              onClick={handleScan}
              className="library-action"
              disabled={isScanning}
              title={
                isScanning
                  ? "Refreshing library"
                  : "Refresh library and metadata"
              }
            >
              <RefreshCw
                size={14}
                className={isScanning ? "animate-spin" : ""}
              />
            </button>
          </div>
        </header>
      )}

      {scanError && (
        <p className="library-folder-message error" role="alert">
          {scanError}
        </p>
      )}
      {isScanning && (
        <div className="library-subtoolbar">
          <div className="scan-status">
            <span>{scanProgress.current || "Scanning library…"}</span>
            <span>
              {scanProgress.done}/{scanProgress.total}
            </span>
            <div className="scan-progress">
              <span
                style={{
                  width: `${Math.min(100, (scanProgress.done / Math.max(1, scanProgress.total)) * 100)}%`,
                }}
              />
            </div>
          </div>
        </div>
      )}

      <div
        className="library-content"
        ref={trackListRef}
        onScroll={handleLibraryScroll}
      >
        <div
          className={`library-surface${viewTransitionsAvailable ? "" : ` library-motion-surface is-${libraryMotion.direction}`}`}
        >
          {keepSectionsLoaded
            ? categoryPanels
            : categoryPanels.filter(
                (_, index) =>
                  (["genres", "years", "folders"] as const)[index] === libView,
              )}

          <div
            className="library-panel"
            hidden={
              !(
                libView === "tracks" ||
                libView === "favorites" ||
                (isCategoryView && categoryFilter !== null)
              )
            }
          >
          {(libView === "tracks" ||
            libView === "favorites" ||
            (isCategoryView && categoryFilter !== null)) &&
            shownTracks.length > 0 && (
              <div
                className="track-table"
                style={
                  {
                    "--track-grid-template": trackGridTemplate,
                  } as CSSProperties
                }
              >
                {categoryFilter && (
                  <button
                    className={`category-back${isScanning ? " disabled" : ""}`}
                    onClick={
                      isScanning
                        ? undefined
                        : () =>
                            runLibraryUpdate(
                              () => setCategoryFilter(null),
                              "context",
                              "backward",
                            )
                    }
                    disabled={isScanning}
                    aria-disabled={isScanning}
                    title={
                      isScanning ? "Library scanning in progress" : undefined
                    }
                  >
                    ← {libView.toUpperCase()} / {categoryFilter}
                  </button>
                )}
                <div className="track-table-heading">
                  <span>TITLE ↓</span>
                  {visibleColumns.artist && <span>ARTIST</span>}
                  {visibleColumns.album && <span>ALBUM</span>}
                  {visibleColumns.codec && <span>CODEC</span>}
                  <span>LENGTH</span>
                </div>
                <div
                  className="track-list"
                  style={{
                    position: "relative",
                    height: shownTracks.length * ROW_HEIGHT,
                  }}
                >
                  <div style={{ height: visibleRange.start * ROW_HEIGHT }} />
                  {visibleTracks.map((track: Track, localIndex: number) => {
                    const i = visibleRange.start + localIndex;
                    const isSelected = selectedTrack?.id === track.id;
                    const isPlaying = playingTrackId === track.id;
                    return (
                      <div
                        key={track.id}
                        style={{
                          position: "absolute",
                          top: i * ROW_HEIGHT,
                          width: "100%",
                        }}
                      >
                        <TrackRow
                          track={track}
                          index={i}
                          isSelected={isSelected}
                          isPlaying={isPlaying}
                          visibleColumns={visibleColumns}
                          onPlay={() => void playCollection(shownTracks, i)}
                        />
                      </div>
                    );
                  })}
                  <div
                    style={{
                      height: Math.max(
                        0,
                        (shownTracks.length - visibleRange.end) * ROW_HEIGHT,
                      ),
                    }}
                  />
                </div>
              </div>
            )}

          </div>

          {(keepSectionsLoaded || libView === "albums") && albumPanel}

          {(keepSectionsLoaded || libView === "artists") && artistPanel}

          {!loading &&
            (((libView === "tracks" ||
              libView === "favorites" ||
              isCategoryView) &&
              !isBrowsingCategories &&
              shownTracks.length === 0) ||
              (isBrowsingCategories && activeCategories.length === 0) ||
              (libView === "albums" &&
                shownAlbums.length === 0 &&
                !libraryAlbumsLoading) ||
              (libView === "artists" && shownArtists.length === 0)) && (
              <div className="library-empty">
                <Music size={30} />
                <span>
                  {query
                    ? "No matches found"
                    : isBrowsingCategories && libView === "genres"
                      ? "No genre metadata"
                      : isBrowsingCategories && libView === "years"
                        ? "No year metadata"
                        : libView === "favorites"
                          ? "No favorite tracks yet"
                          : "Your library is empty"}
                </span>
                <p>
                  {query
                    ? "Try a different search."
                    : isBrowsingCategories &&
                        (libView === "genres" || libView === "years")
                      ? "Tracks without this tag are still available in the Tracks tab."
                      : libView === "favorites"
                        ? "Mark a track as a favorite from its options menu."
                        : "Add a music folder to start building your collection."}
                </p>
              </div>
            )}
        </div>
      </div>
    </div>
  );
}
