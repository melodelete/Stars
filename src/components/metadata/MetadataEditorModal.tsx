import { useEffect, useMemo, useState, type FormEvent } from "react";
import { Music2, RotateCcw, Save, X } from "lucide-react";
import {
  libraryUpdateTrackMetadata,
  type Track,
  type TrackMetadataUpdate,
} from "../../lib/api";
import { useMetadataEditorStore } from "../../stores/metadataEditorStore";
import { useAudioStore } from "../../stores/useAudioStore";
import { useStore } from "../../store";
import { usePresence } from "../../hooks/usePresence";

interface MetadataDraft {
  title: string;
  artist: string;
  albumArtist: string;
  album: string;
  genre: string;
  year: string;
  trackNo: string;
  trackTotal: string;
  discNo: string;
  discTotal: string;
}

function draftFromTrack(track: Track): MetadataDraft {
  return {
    title: track.title ?? "",
    artist: track.artist ?? "",
    albumArtist: track.album_artist ?? "",
    album: track.album ?? "",
    genre: track.genre ?? "",
    year: track.year ?? "",
    trackNo: track.track_no == null ? "" : String(track.track_no),
    trackTotal: track.track_total == null ? "" : String(track.track_total),
    discNo: track.disc_no == null ? "" : String(track.disc_no),
    discTotal: track.disc_total == null ? "" : String(track.disc_total),
  };
}

function parseOptionalInteger(
  value: string,
  label: string,
): { value: number | null; error?: string } {
  const trimmed = value.trim();
  if (!trimmed) return { value: null };
  const number = Number(trimmed);
  if (!Number.isInteger(number) || number < 0 || number > 4_294_967_295) {
    return { value: null, error: `${label} must be a whole number.` };
  }
  return { value: number };
}

function normalizedText(value: string): string | null {
  const trimmed = value.trim();
  return trimmed ? trimmed : null;
}

function applyMetadataToStores(updated: Track) {
  useStore.setState((state) => ({
    tracks: state.tracks.map((track) =>
      track.path === updated.path ? { ...track, ...updated } : track,
    ),
    playlistTracks: state.playlistTracks.map((track) =>
      track.path === updated.path ? { ...track, ...updated } : track,
    ),
    favoriteTracks: state.favoriteTracks.map((track) =>
      track.path === updated.path ? { ...track, ...updated } : track,
    ),
    selectedTrack:
      state.selectedTrack?.path === updated.path
        ? { ...state.selectedTrack, ...updated }
        : state.selectedTrack,
    recentTracks: state.recentTracks.map((entry) =>
      entry.track.path === updated.path
        ? { ...entry, track: { ...entry.track, ...updated } }
        : entry,
    ),
  }));

  const audio = useAudioStore.getState();
  if (audio.state.track?.path === updated.path) {
    audio.setState({
      track: {
        ...audio.state.track,
        title: updated.title || audio.state.track.title,
        artist: updated.artist || audio.state.track.artist,
        album: updated.album || audio.state.track.album,
      },
    });
  }

  void useStore
    .getState()
    .fetchLibraryAlbums(false, true)
    .catch((error: unknown) =>
      console.error("Could not refresh albums after metadata edit", error),
    );
  void useStore
    .getState()
    .fetchArtists(undefined, true)
    .catch((error: unknown) =>
      console.error("Could not refresh artists after metadata edit", error),
    );
  void useStore
    .getState()
    .loadPlaylists()
    .catch((error: unknown) =>
      console.error("Could not refresh playlists after metadata edit", error),
    );
}

export function MetadataEditorModal() {
  const track = useMetadataEditorStore((state) => state.track);
  const close = useMetadataEditorStore((state) => state.close);
  const presence = usePresence(track);
  const activeTrack = presence.presentValue;
  const [draft, setDraft] = useState<MetadataDraft | null>(null);
  const [initialDraft, setInitialDraft] = useState<MetadataDraft | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!track) return;
    const next = draftFromTrack(track);
    setDraft(next);
    setInitialDraft(next);
    setError("");
    setBusy(false);
  }, [track]);

  const dirty = useMemo(
    () =>
      Boolean(
        draft &&
        initialDraft &&
        JSON.stringify(draft) !== JSON.stringify(initialDraft),
      ),
    [draft, initialDraft],
  );

  if (!activeTrack || !draft || !presence.shouldRender) return null;

  const setField = (key: keyof MetadataDraft, value: string) => {
    setDraft((current) => (current ? { ...current, [key]: value } : current));
  };

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (busy) return;
    setError("");
    const year = parseOptionalInteger(draft.year, "Year");
    const trackNo = parseOptionalInteger(draft.trackNo, "Track number");
    const trackTotal = parseOptionalInteger(draft.trackTotal, "Track total");
    const discNo = parseOptionalInteger(draft.discNo, "Disc number");
    const discTotal = parseOptionalInteger(draft.discTotal, "Disc total");
    const validationError =
      year.error ??
      trackNo.error ??
      trackTotal.error ??
      discNo.error ??
      discTotal.error;
    if (validationError) {
      setError(validationError);
      return;
    }
    const update: TrackMetadataUpdate = {
      title: normalizedText(draft.title),
      artist: normalizedText(draft.artist),
      album: normalizedText(draft.album),
      albumArtist: normalizedText(draft.albumArtist),
      genre: normalizedText(draft.genre),
      year: year.value,
      trackNo: trackNo.value,
      trackTotal: trackTotal.value,
      discNo: discNo.value,
      discTotal: discTotal.value,
    };
    setBusy(true);
    try {
      const updated = await libraryUpdateTrackMetadata(
        activeTrack.path,
        update,
      );
      applyMetadataToStores(updated);
      close();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : String(reason));
      setBusy(false);
    }
  };

  return (
    <div
      className="modal-overlay"
      role="presentation"
      data-presence={presence.phase}
      aria-hidden={presence.phase === "exiting"}
      onMouseDown={(event) => {
        if (event.target === event.currentTarget && !busy) close();
      }}
    >
      <form
        className="modal-content metadata-editor-modal"
        onSubmit={(event) => void submit(event)}
        onKeyDown={(event) => {
          if (event.key === "Escape" && !busy) close();
        }}
      >
        <div className="modal-header metadata-editor-header">
          <div>
            <span className="metadata-editor-eyebrow">
              <Music2 size={12} /> METADATA EDITOR
            </span>
            <h2>
              {activeTrack.title || activeTrack.path.split(/[\\/]/).pop()}
            </h2>
            <p title={activeTrack.path}>{activeTrack.path}</p>
          </div>
          <button
            type="button"
            className="modal-close"
            onClick={close}
            disabled={busy}
            aria-label="Close metadata editor"
          >
            <X size={16} />
          </button>
        </div>

        <div className="metadata-editor-grid">
          <label className="metadata-field metadata-field-wide">
            <span>Title</span>
            <input
              className="settings-select"
              value={draft.title}
              onChange={(event) => setField("title", event.target.value)}
            />
          </label>
          <label className="metadata-field">
            <span>Artist</span>
            <input
              className="settings-select"
              value={draft.artist}
              onChange={(event) => setField("artist", event.target.value)}
            />
          </label>
          <label className="metadata-field">
            <span>Album Artist</span>
            <input
              className="settings-select"
              value={draft.albumArtist}
              onChange={(event) => setField("albumArtist", event.target.value)}
            />
          </label>
          <label className="metadata-field metadata-field-wide">
            <span>Album</span>
            <input
              className="settings-select"
              value={draft.album}
              onChange={(event) => setField("album", event.target.value)}
            />
          </label>
          <label className="metadata-field">
            <span>Genre</span>
            <input
              className="settings-select"
              value={draft.genre}
              onChange={(event) => setField("genre", event.target.value)}
            />
          </label>
          <label className="metadata-field">
            <span>Year</span>
            <input
              className="settings-select"
              type="number"
              min={0}
              value={draft.year}
              onChange={(event) => setField("year", event.target.value)}
            />
          </label>
          <label className="metadata-field">
            <span>Track #</span>
            <input
              className="settings-select"
              type="number"
              min={0}
              value={draft.trackNo}
              onChange={(event) => setField("trackNo", event.target.value)}
            />
          </label>
          <label className="metadata-field">
            <span>Track Total</span>
            <input
              className="settings-select"
              type="number"
              min={0}
              value={draft.trackTotal}
              onChange={(event) => setField("trackTotal", event.target.value)}
            />
          </label>
          <label className="metadata-field">
            <span>Disc #</span>
            <input
              className="settings-select"
              type="number"
              min={0}
              value={draft.discNo}
              onChange={(event) => setField("discNo", event.target.value)}
            />
          </label>
          <label className="metadata-field">
            <span>Disc Total</span>
            <input
              className="settings-select"
              type="number"
              min={0}
              value={draft.discTotal}
              onChange={(event) => setField("discTotal", event.target.value)}
            />
          </label>
        </div>

        {error && (
          <p className="metadata-editor-error" role="alert">
            {error}
          </p>
        )}

        <div className="modal-actions metadata-editor-actions">
          <button
            type="button"
            className="settings-button secondary"
            onClick={() => {
              if (initialDraft) setDraft(initialDraft);
              setError("");
            }}
            disabled={!dirty || busy}
          >
            <RotateCcw size={13} /> Revert
          </button>
          <button
            type="button"
            className="settings-button secondary"
            onClick={close}
            disabled={busy}
          >
            Cancel
          </button>
          <button
            type="submit"
            className="settings-button primary"
            disabled={!dirty || busy}
          >
            <Save size={13} /> {busy ? "Saving…" : "Save Metadata"}
          </button>
        </div>
      </form>
    </div>
  );
}
