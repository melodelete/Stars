import { create } from "zustand";

const GRAPH_ENABLED_KEY = "stars-library-graph-enabled-v1";

function loadEnabled(): boolean {
  if (typeof localStorage === "undefined") return false;
  try {
    return localStorage.getItem(GRAPH_ENABLED_KEY) === "true";
  } catch {
    return false;
  }
}

interface GraphState {
  enabled: boolean;
  setEnabled: (enabled: boolean) => void;
}

export const useGraphStore = create<GraphState>((set) => ({
  enabled: loadEnabled(),
  setEnabled: (enabled) => {
    try {
      localStorage.setItem(GRAPH_ENABLED_KEY, String(enabled));
    } catch {
      // Ignore storage failures.
    }
    set({ enabled });
  },
}));
