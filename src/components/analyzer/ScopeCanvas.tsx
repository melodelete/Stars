import { useEffect, useRef } from "react";
import {
  getVisualizerFrame,
  startVisualizerFrames,
  subscribeVisualizerFrames,
} from "@/hooks/useVisualizerFrames";
import {
  createScopeRenderState,
  drawScope,
  IDLE_FRAME,
  prepareCanvas,
  releaseScopeRenderState,
} from "@/lib/visualizerDraw";
import type { ScopeKind, ScopeSettingsMap } from "@/types/visualizer";
import { useThemeStore } from "@/stores/themeStore";
import { useFullscreenStore } from "@/stores/useFullscreenStore";

interface ScopeCanvasProps {
  scope: ScopeKind;
  settings: ScopeSettingsMap;
  className?: string;
}

export function ScopeCanvas({ scope, settings, className }: ScopeCanvasProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const renderRef = useRef<() => void>(() => {});
  const stateRef = useRef(createScopeRenderState());
  const settingsRef = useRef(settings);
  settingsRef.current = settings;
  const themeSignature = useThemeStore(
    (state) => `${state.presetId}:${state.accent}`,
  );

  renderRef.current = () => {
    if (useFullscreenStore.getState().open) return;
    if (document.visibilityState === "hidden") return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const frame = getVisualizerFrame();
    const surface = prepareCanvas(canvas);
    if (surface) {
      drawScope(
        surface,
        frame ?? IDLE_FRAME,
        scope,
        settingsRef.current,
        stateRef.current,
        !frame,
      );
    }
  };

  useEffect(() => {
    stateRef.current = createScopeRenderState();
    const canvas = canvasRef.current;
    const release = startVisualizerFrames();
    const unsubscribe = subscribeVisualizerFrames(() => renderRef.current());
    const observer = new ResizeObserver(() => renderRef.current());
    const handleVisibilityChange = () => {
      if (document.visibilityState === "visible") renderRef.current();
    };
    if (canvas) observer.observe(canvas);
    document.addEventListener("visibilitychange", handleVisibilityChange);
    renderRef.current();
    return () => {
      unsubscribe();
      observer.disconnect();
      document.removeEventListener("visibilitychange", handleVisibilityChange);
      release();
      releaseScopeRenderState(stateRef.current);
      if (canvas) {
        canvas.width = 0;
        canvas.height = 0;
      }
    };
  }, [scope]);

  useEffect(() => {
    renderRef.current();
  }, [settings, scope, themeSignature]);

  return (
    <canvas
      ref={canvasRef}
      className={className ?? "visualizer-canvas"}
      aria-label={`${scope} visualizer`}
    />
  );
}
