import {
  BookOpen,
  Check,
  CirclePlus,
  MoreHorizontal,
  Heart,
  Pencil,
  Star,
  ListMusic,
  ListPlus,
  Play,
  Search,
  SkipForward,
} from "lucide-react";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { formatTime } from "../components/ui";
import { useStore } from "../store";
import { useAudioControls } from "@/hooks/useAudioEvents";
import { useNearViewport } from "@/hooks/useNearViewport";
import { useAudioStore } from "@/stores/useAudioStore";
import { useMetadataEditorStore } from "@/stores/metadataEditorStore";
import {
  libraryTrackPlaylistIds,
  trackSourceKind,
  trackSourceLabel,
  type Track,
} from "../lib/api";
import { artworkFileUrl } from "../lib/artwork";

type TrackRowProps = {
  track: Track;
  index: number;
  isSelected?: boolean;
  isPlaying?: boolean;
  compact?: boolean;
  showIndex?: boolean;
  visibleColumns?: { artist: boolean; album: boolean; codec: boolean };
  onPlay?: (track: Track) => void;
};

export function TrackRow({
  track,
  index,
  isSelected = false,
  isPlaying = false,
  compact,
  showIndex = true,
  visibleColumns,
  onPlay,
}: TrackRowProps) {
  const setSelectedTrack = useStore((s) => s.setSelectedTrack);
  const { play, addToQueue, addToQueueNext, playNext } = useAudioControls();
  const playlists = useStore((s) => s.playlists);
  const createPlaylist = useStore((s) => s.createPlaylist);
  const removeTrackFromPlaylist = useStore((s) => s.removeTrackFromPlaylist);
  const preference = useStore((s) => s.trackPreferences[track.id]);
  const cachedArtUrl = useStore((s) => s.artCache[track.path] ?? null);
  const artUrl = artworkFileUrl(track.art_path) ?? cachedArtUrl;
  const preloadTrackArt = useStore((s) => s.preloadTrackArt);
  const setTrackRating = useStore((s) => s.setTrackRating);
  const setTrackFavorite = useStore((s) => s.setTrackFavorite);
  const addTrackToPlaylist = useStore((s) => s.addTrackToPlaylist);
  const fetchLyrics = useStore((s) => s.fetchLyrics);
  const setLyricsOpen = useStore((s) => s.setLyricsOpen);
  const openMetadataEditor = useMetadataEditorStore((state) => state.open);
  const [actionsOpen, setActionsOpen] = useState(false);
  const [actionsMenuPosition, setActionsMenuPosition] = useState<{
    x: number;
    y: number;
  } | null>(null);
  const actionsMenuRef = useRef<HTMLDivElement>(null);
  const [actionMessage, setActionMessage] = useState("");
  const [isHovered, setIsHovered] = useState(false);
  const [playlistPopoverOpen, setPlaylistPopoverOpen] = useState(false);
  const [playlistQuery, setPlaylistQuery] = useState("");
  const [playlistMembership, setPlaylistMembership] =
    useState<Set<number> | null>(null);
  const [playlistBusyId, setPlaylistBusyId] = useState<number | null>(null);
  const [playlistError, setPlaylistError] = useState("");
  const [newPlaylistOpen, setNewPlaylistOpen] = useState(false);
  const [newPlaylistName, setNewPlaylistName] = useState("");
  const [queueFeedback, setQueueFeedback] = useState<"next" | "queue" | null>(
    null,
  );
  const playlistPopoverRef = useRef<HTMLSpanElement>(null);
  const queueFeedbackTimer = useRef<number | null>(null);
  const { ref: rowRef, near: nearViewport } = useNearViewport<HTMLDivElement>();

  // Long, non-virtualized lists such as a large playlist should not fetch every
  // cover at once. Fetch once the row is near the viewport, and refetch if a
  // cached cover was evicted.
  useEffect(() => {
    if (nearViewport && !artUrl) void preloadTrackArt(track.path);
  }, [artUrl, nearViewport, preloadTrackArt, track.path]);

  const title = track.title || track.path.split("/").pop() || "Unknown";
  const artist = track.artist || "Unknown Artist";
  const album = track.album || "—";
  const duration = track.duration_sec ? formatTime(track.duration_sec) : "";
  const sourceKind = trackSourceKind(track.path);
  const codec = sourceKind
    ? "STREAM"
    : track.path.split(".").pop()?.toUpperCase() || "—";
  const editablePlaylists = playlists.filter(
    (playlist) => playlist.kind !== "dynamic" && playlist.id >= 0,
  );
  const filteredPlaylists = editablePlaylists.filter((playlist) =>
    playlist.name.toLowerCase().includes(playlistQuery.trim().toLowerCase()),
  );

  useEffect(() => {
    if (!playlistPopoverOpen) {
      setPlaylistMembership(null);
      return;
    }
    let cancelled = false;
    setPlaylistMembership(null);
    void libraryTrackPlaylistIds(track.id)
      .then((ids) => {
        if (!cancelled) setPlaylistMembership(new Set(ids));
      })
      .catch(() => {
        if (!cancelled) setPlaylistMembership(new Set());
      });
    return () => {
      cancelled = true;
    };
  }, [playlistPopoverOpen, track.id]);

  useLayoutEffect(() => {
    if (!actionsOpen || !actionsMenuPosition || !actionsMenuRef.current) {
      return;
    }
    const rect = actionsMenuRef.current.getBoundingClientRect();
    const maxX = window.innerWidth - rect.width - 8;
    const maxY = window.innerHeight - rect.height - 8;
    const x = Math.max(8, Math.min(actionsMenuPosition.x, maxX));
    const y = Math.max(8, Math.min(actionsMenuPosition.y, maxY));
    if (x !== actionsMenuPosition.x || y !== actionsMenuPosition.y) {
      setActionsMenuPosition({ x, y });
    }
  }, [actionsMenuPosition, actionsOpen]);

  useEffect(() => {
    if (!actionsOpen) return;
    const handlePointerDown = (event: PointerEvent) => {
      if (
        actionsMenuRef.current &&
        !actionsMenuRef.current.contains(event.target as Node)
      ) {
        setActionsOpen(false);
        setActionsMenuPosition(null);
        setActionMessage("");
      }
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setActionsOpen(false);
        setActionsMenuPosition(null);
        setActionMessage("");
      }
    };
    document.addEventListener("pointerdown", handlePointerDown);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("pointerdown", handlePointerDown);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [actionsOpen]);

  useEffect(() => {
    if (!playlistPopoverOpen) return;
    const handlePointerDown = (event: PointerEvent) => {
      if (
        playlistPopoverRef.current &&
        !playlistPopoverRef.current.contains(event.target as Node)
      ) {
        setPlaylistPopoverOpen(false);
      }
    };
    document.addEventListener("pointerdown", handlePointerDown);
    return () => document.removeEventListener("pointerdown", handlePointerDown);
  }, [playlistPopoverOpen]);

  useEffect(
    () => () => {
      if (queueFeedbackTimer.current !== null) {
        window.clearTimeout(queueFeedbackTimer.current);
      }
    },
    [],
  );

  const queuedTrack = () => ({
    path: track.path,
    title,
    artist: track.artist || "",
    album: track.album || "",
    duration: track.duration_sec || 0,
    sampleRate: 0,
    channels: 0,
    bitDepth: 0,
    codec,
  });

  const showQueueFeedback = (kind: "next" | "queue") => {
    setQueueFeedback(kind);
    if (queueFeedbackTimer.current !== null) {
      window.clearTimeout(queueFeedbackTimer.current);
    }
    queueFeedbackTimer.current = window.setTimeout(
      () => setQueueFeedback(null),
      1200,
    );
  };

  const queueNext = () => {
    addToQueueNext(queuedTrack());
    void playNext(track.path);
    showQueueFeedback("next");
  };

  const queueLast = () => {
    addToQueue([queuedTrack()]);
    showQueueFeedback("queue");
  };

  const togglePlaylistMembership = async (playlistId: number) => {
    if (playlistBusyId !== null) return;
    setPlaylistBusyId(playlistId);
    setPlaylistError("");
    try {
      const isMember = playlistMembership?.has(playlistId) ?? false;
      if (isMember) {
        await removeTrackFromPlaylist(playlistId, track.id);
      } else {
        await addTrackToPlaylist(playlistId, track.id);
      }
      setPlaylistMembership((current) => {
        const next = new Set(current ?? []);
        if (isMember) next.delete(playlistId);
        else next.add(playlistId);
        return next;
      });
    } catch (error) {
      setPlaylistError(error instanceof Error ? error.message : String(error));
    } finally {
      setPlaylistBusyId(null);
    }
  };

  const createPlaylistAndAdd = async () => {
    const name = newPlaylistName.trim();
    if (!name || playlistBusyId !== null) return;
    setPlaylistBusyId(-1);
    setPlaylistError("");
    try {
      const playlistId = await createPlaylist(name);
      await addTrackToPlaylist(playlistId, track.id);
      setPlaylistMembership((current) => {
        const next = new Set(current ?? []);
        next.add(playlistId);
        return next;
      });
      setNewPlaylistName("");
      setNewPlaylistOpen(false);
    } catch (error) {
      setPlaylistError(error instanceof Error ? error.message : String(error));
    } finally {
      setPlaylistBusyId(null);
    }
  };

  return (
    <div
      ref={rowRef}
      className={`group track-row ${isSelected ? "selected" : ""} ${isPlaying ? "active" : ""} ${compact ? "compact" : ""}`}
      onContextMenu={
        compact
          ? undefined
          : (event) => {
              event.preventDefault();
              event.stopPropagation();
              setActionsMenuPosition({
                x: event.clientX,
                y: event.clientY,
              });
              setActionsOpen(true);
            }
      }
      onClick={(e) => {
        if (e.detail === 2) {
          // Double-click to play. Playlist views pass a handler so the whole
          // playlist becomes the queue and the playlist is marked as played.
          if (onPlay) onPlay(track);
          else void play(track.path);
        } else {
          setSelectedTrack(track);
        }
      }}
      onMouseEnter={() => setIsHovered(true)}
      onMouseLeave={() => setIsHovered(false)}
    >
      <div className="track-title-cell">
        {showIndex && (
          <span className="track-index">
            {isPlaying ? (
              <span className="playing-bars" aria-label="Now playing">
                <span></span>
                <span></span>
                <span></span>
                <span></span>
              </span>
            ) : isHovered || isSelected ? (
              <Play size={12} className="playing-bars" />
            ) : (
              index + 1
            )}
          </span>
        )}
        <span className="track-art-frame">
          <span className="track-art track-art-empty" aria-hidden="true">
            {title.charAt(0).toUpperCase()}
          </span>
          {artUrl && (
            <img
              src={artUrl}
              alt=""
              className="track-art track-art-image"
              loading="lazy"
              decoding="async"
            />
          )}
        </span>
        <div className="track-title-copy">
          <div className="track-title-text">
            {title}
            {sourceKind && (
              <span
                className={`track-source-badge is-${sourceKind}`}
                title={`Streamed from ${trackSourceLabel(track.path)}`}
              >
                {trackSourceLabel(track.path)}
              </span>
            )}
          </div>
          <div className="track-artist-mobile">{artist}</div>
        </div>
      </div>
      {visibleColumns?.artist !== false && (
        <span className="track-artist-cell">{artist}</span>
      )}
      {visibleColumns?.album !== false && (
        <span className="track-album-cell">{album}</span>
      )}
      {visibleColumns?.codec !== false && (
        <span className="track-codec-cell">{codec}</span>
      )}
      <span className="track-duration-cell">
        <span className="track-duration-value">{duration}</span>
        <span className="track-inline-actions">
          <button
            type="button"
            className={`track-inline-action${preference?.favorite ? " active" : ""}`}
            aria-label={
              preference?.favorite
                ? `Remove ${title} from favorites`
                : `Add ${title} to favorites`
            }
            title={preference?.favorite ? "Unfavorite" : "Favorite"}
            onClick={(event) => {
              event.stopPropagation();
              void setTrackFavorite(track.id, !preference?.favorite);
            }}
          >
            <Heart
              size={14}
              fill={preference?.favorite ? "currentColor" : "none"}
            />
          </button>

          <span className="track-playlist-anchor" ref={playlistPopoverRef}>
            <button
              type="button"
              className={`track-inline-action${playlistPopoverOpen ? " active" : ""}`}
              aria-label={`Add ${title} to a playlist`}
              aria-expanded={playlistPopoverOpen}
              title="Add to playlist"
              onClick={(event) => {
                event.stopPropagation();
                setPlaylistPopoverOpen((open) => !open);
                setPlaylistQuery("");
                setPlaylistError("");
                setNewPlaylistOpen(false);
              }}
            >
              <ListMusic size={15} />
            </button>
            {playlistPopoverOpen && (
              <div
                className="track-playlist-popover"
                onClick={(event) => event.stopPropagation()}
              >
                <div className="track-playlist-popover-head">
                  <div>
                    <strong>{title}</strong>
                    <p>Add or remove this track from playlists</p>
                  </div>
                  <button
                    type="button"
                    className="track-playlist-new"
                    onClick={() => setNewPlaylistOpen((open) => !open)}
                  >
                    New playlist
                  </button>
                </div>
                {newPlaylistOpen && (
                  <div className="track-playlist-create">
                    <input
                      autoFocus
                      value={newPlaylistName}
                      onChange={(event) =>
                        setNewPlaylistName(event.target.value)
                      }
                      onKeyDown={(event) => {
                        if (event.key === "Enter") {
                          event.preventDefault();
                          void createPlaylistAndAdd();
                        }
                      }}
                      placeholder="Playlist name"
                    />
                    <button
                      type="button"
                      onClick={() => void createPlaylistAndAdd()}
                      disabled={
                        !newPlaylistName.trim() || playlistBusyId !== null
                      }
                    >
                      Create
                    </button>
                  </div>
                )}
                <label className="track-playlist-search">
                  <Search size={13} />
                  <input
                    value={playlistQuery}
                    onChange={(event) => setPlaylistQuery(event.target.value)}
                    placeholder="Search playlists..."
                  />
                </label>
                {playlistError && (
                  <span className="track-playlist-error" role="alert">
                    {playlistError}
                  </span>
                )}
                <div className="track-playlist-list">
                  {playlistMembership === null ? (
                    <span className="track-playlist-empty">
                      Loading playlists…
                    </span>
                  ) : filteredPlaylists.length === 0 ? (
                    <span className="track-playlist-empty">
                      No matching playlists
                    </span>
                  ) : (
                    filteredPlaylists.map((playlist) => {
                      const isMember = playlistMembership.has(playlist.id);
                      return (
                        <button
                          key={playlist.id}
                          type="button"
                          className={`track-playlist-row${isMember ? " selected" : ""}`}
                          disabled={playlistBusyId !== null}
                          onClick={() =>
                            void togglePlaylistMembership(playlist.id)
                          }
                        >
                          <span>{playlist.name}</span>
                          {isMember ? (
                            <Check size={14} />
                          ) : (
                            <CirclePlus size={14} />
                          )}
                        </button>
                      );
                    })
                  )}
                </div>
              </div>
            )}
          </span>

          <button
            type="button"
            className="track-inline-action"
            aria-label={`Play ${title} next`}
            title="Play next"
            onClick={(event) => {
              event.stopPropagation();
              queueNext();
            }}
          >
            {queueFeedback === "next" ? (
              <Check size={15} />
            ) : (
              <SkipForward size={15} />
            )}
          </button>

          <button
            type="button"
            className="track-inline-action"
            aria-label={`Add ${title} to the end of the queue`}
            title="Add to queue"
            onClick={(event) => {
              event.stopPropagation();
              queueLast();
            }}
          >
            {queueFeedback === "queue" ? (
              <Check size={15} />
            ) : (
              <CirclePlus size={15} />
            )}
          </button>

          {compact && (
            <button
              type="button"
              onClick={(event) => {
                event.stopPropagation();
                setActionsOpen(!actionsOpen);
                setActionMessage("");
              }}
              className="track-actions-toggle"
              aria-label={`Track options for ${title}`}
              aria-expanded={actionsOpen}
            >
              <MoreHorizontal size={15} />
            </button>
          )}
        </span>
      </span>
      {actionsOpen && (
        <div
          ref={actionsMenuRef}
          className="track-actions-menu"
          style={
            actionsMenuPosition
              ? {
                  position: "fixed",
                  left: actionsMenuPosition.x,
                  top: actionsMenuPosition.y,
                  right: "auto",
                }
              : undefined
          }
          onClick={(event) => event.stopPropagation()}
        >
          <span className="track-actions-label">RATING</span>
          <div className="track-rating-buttons">
            {[1, 2, 3, 4, 5].map((rating) => (
              <button
                key={rating}
                aria-label={`Rate ${title} ${rating} star${rating === 1 ? "" : "s"}`}
                title={`${rating} star${rating === 1 ? "" : "s"}`}
                onClick={async () => {
                  try {
                    await setTrackRating(
                      track.id,
                      preference?.rating === rating ? 0 : rating,
                    );
                    setActionMessage(
                      preference?.rating === rating
                        ? "Rating cleared"
                        : "Rating saved",
                    );
                  } catch (error) {
                    setActionMessage(
                      error instanceof Error ? error.message : String(error),
                    );
                  }
                }}
              >
                <Star
                  size={13}
                  fill={
                    rating <= (preference?.rating ?? 0)
                      ? "currentColor"
                      : "none"
                  }
                />
              </button>
            ))}
          </div>
          <button
            className="track-action-menu-item"
            onClick={() => {
              void fetchLyrics(track.path).catch((error: unknown) =>
                setActionMessage(
                  error instanceof Error ? error.message : String(error),
                ),
              );
              setLyricsOpen(true);
              setActionMessage(`Viewing lyrics for ${title}`);
            }}
          >
            <BookOpen size={13} /> View lyrics
          </button>
          {!sourceKind && (
            <button
              className="track-action-menu-item"
              onClick={() => {
                setActionsOpen(false);
                setActionMessage("");
                openMetadataEditor(track);
              }}
            >
              <Pencil size={13} /> Edit metadata
            </button>
          )}
          <button className="track-action-menu-item" onClick={queueNext}>
            <SkipForward size={13} /> Play next
          </button>
          <button
            className="track-action-menu-item"
            onClick={() => {
              const { queue } = useAudioStore.getState();
              // Always append without moving currentIndex. A queued track is
              // upcoming, not the current one, so TrackEnded can pick it up.
              addToQueue([queuedTrack()]);
              setActionMessage(`Added to queue (${queue.length + 1} tracks)`);
            }}
          >
            <ListPlus size={13} /> Add to queue
          </button>
          <button
            className="track-action-menu-item"
            onClick={async () => {
              try {
                await setTrackFavorite(track.id, !preference?.favorite);
                setActionMessage(
                  preference?.favorite
                    ? "Removed from favorites"
                    : "Added to favorites",
                );
              } catch (error) {
                setActionMessage(
                  error instanceof Error ? error.message : String(error),
                );
              }
            }}
          >
            <Heart
              size={13}
              fill={preference?.favorite ? "currentColor" : "none"}
            />
            {preference?.favorite ? "Unfavorite" : "Add to favorites"}
          </button>
          <span className="track-actions-label">ADD TO PLAYLIST</span>
          {playlists.some((playlist) => playlist.kind !== "dynamic") ? (
            playlists
              .filter((playlist) => playlist.kind !== "dynamic")
              .map((playlist) => (
                <button
                  className="track-action-menu-item"
                  key={playlist.id}
                  onClick={async () => {
                    try {
                      await addTrackToPlaylist(playlist.id, track.id);
                      setActionMessage(`Added to ${playlist.name}`);
                    } catch (error) {
                      setActionMessage(
                        error instanceof Error ? error.message : String(error),
                      );
                    }
                  }}
                >
                  {playlist.name}
                </button>
              ))
          ) : (
            <span className="track-actions-empty">Create a playlist first</span>
          )}
          {actionMessage && (
            <span className="track-actions-message" role="status">
              {actionMessage}
            </span>
          )}
        </div>
      )}
    </div>
  );
}
