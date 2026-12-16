import { create } from "zustand";
import type { Track } from "../lib/api";

interface MetadataEditorState {
  track: Track | null;
  open: (track: Track) => void;
  close: () => void;
}

export const useMetadataEditorStore = create<MetadataEditorState>((set) => ({
  track: null,
  open: (track) => set({ track }),
  close: () => set({ track: null }),
}));
