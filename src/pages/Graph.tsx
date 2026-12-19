import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type PointerEvent as ReactPointerEvent,
} from "react";
import { useAnimatedAppNavigate } from "../hooks/useAnimatedAppNavigate";
import {
  ExternalLink,
  Focus,
  Maximize2,
  Network,
  RotateCcw,
  Search,
  SlidersHorizontal,
  X,
} from "lucide-react";
import {
  libraryArtistGraph,
  type ArtistGraphData,
  type ArtistGraphEdge,
  type ArtistGraphNode,
} from "../lib/api";
import { useGraphStore } from "../stores/graphStore";
import { useStore } from "../store";
import { usePersistedUiState } from "../lib/persistedUiState";

type GraphMode = "full" | "focus";

interface PositionedNode extends ArtistGraphNode {
  x: number;
  y: number;
  radius: number;
  degree: number;
}

interface GraphLayout {
  nodes: PositionedNode[];
  byKey: Map<string, PositionedNode>;
}

const MAX_VISIBLE_NODES = 320;
const DEFAULT_FOCUS_LIMIT = 16;
const FOCUS_LIMIT_STEP = 12;
const GOLDEN_ANGLE = 2.399963229728653;

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

function degreeMap(edges: ArtistGraphEdge[]): Map<string, number> {
  const degrees = new Map<string, number>();
  for (const edge of edges) {
    degrees.set(edge.source, (degrees.get(edge.source) ?? 0) + 1);
    degrees.set(edge.target, (degrees.get(edge.target) ?? 0) + 1);
  }
  return degrees;
}

function buildVisibleGraph(
  data: ArtistGraphData,
  edgeStrength: number,
  mode: GraphMode,
  focusKey: string | null,
  focusLimit: number,
) {
  const nodeByKey = new Map(data.nodes.map((node) => [node.key, node]));
  let threshold = edgeStrength;
  let edges = data.edges.filter((edge) => edge.weight >= threshold);
  let usedFallback = false;
  if (edges.length === 0 && data.edges.length > 0) {
    threshold = data.edges.reduce(
      (minimum, edge) => Math.min(minimum, edge.weight),
      data.edges[0]?.weight ?? 1,
    );
    edges = data.edges.filter((edge) => edge.weight === threshold);
    usedFallback = true;
  }

  if (mode === "focus" && focusKey && nodeByKey.has(focusKey)) {
    const incident = edges
      .filter((edge) => edge.source === focusKey || edge.target === focusKey)
      .sort((a, b) => b.weight - a.weight);
    const neighborWeights = new Map<string, number>();
    for (const edge of incident) {
      const neighbor = edge.source === focusKey ? edge.target : edge.source;
      neighborWeights.set(
        neighbor,
        (neighborWeights.get(neighbor) ?? 0) + edge.weight,
      );
    }
    const orderedNeighbors = [...neighborWeights.entries()]
      .sort((a, b) => b[1] - a[1])
      .map(([key]) => key);
    const visibleKeys = new Set([
      focusKey,
      ...orderedNeighbors.slice(0, focusLimit),
    ]);
    const nodes = data.nodes.filter((node) => visibleKeys.has(node.key));
    const focusedEdges = incident.filter(
      (edge) => visibleKeys.has(edge.source) && visibleKeys.has(edge.target),
    );
    return {
      nodes,
      edges: focusedEdges,
      usedFallback,
      threshold,
      hiddenNeighbors: Math.max(0, orderedNeighbors.length - focusLimit),
      totalNeighbors: orderedNeighbors.length,
      capped: false,
    };
  }

  const degrees = degreeMap(edges);
  let nodes = data.nodes.filter((node) => degrees.has(node.key));
  let capped = false;
  if (nodes.length > MAX_VISIBLE_NODES) {
    capped = true;
    nodes = [...nodes]
      .sort(
        (a, b) =>
          (degrees.get(b.key) ?? 0) - (degrees.get(a.key) ?? 0) ||
          b.track_count - a.track_count,
      )
      .slice(0, MAX_VISIBLE_NODES);
    const visibleKeys = new Set(nodes.map((node) => node.key));
    edges = edges.filter(
      (edge) => visibleKeys.has(edge.source) && visibleKeys.has(edge.target),
    );
  }
  return {
    nodes,
    edges,
    usedFallback,
    threshold,
    hiddenNeighbors: 0,
    totalNeighbors: 0,
    capped,
  };
}

function layoutGraph(
  nodes: ArtistGraphNode[],
  edges: ArtistGraphEdge[],
  width: number,
  height: number,
  focusKey: string | null,
): GraphLayout {
  if (!nodes.length) return { nodes: [], byKey: new Map() };
  const degrees = degreeMap(edges);
  const sorted = [...nodes].sort(
    (a, b) =>
      (degrees.get(b.key) ?? 0) - (degrees.get(a.key) ?? 0) ||
      b.track_count - a.track_count,
  );
  const centerX = width / 2;
  const centerY = height / 2;
  const xRadius = Math.max(80, width * 0.42);
  const yRadius = Math.max(60, height * 0.4);
  const maxTracks = Math.max(1, ...nodes.map((node) => node.track_count));
  const maxDegree = Math.max(
    1,
    ...nodes.map((node) => degrees.get(node.key) ?? 0),
  );
  const positioned: PositionedNode[] = [];

  if (focusKey && sorted.some((node) => node.key === focusKey)) {
    const focus = sorted.find((node) => node.key === focusKey)!;
    const focusDegree = degrees.get(focus.key) ?? 0;
    positioned.push({
      ...focus,
      x: centerX,
      y: centerY,
      radius:
        16 +
        10 * Math.sqrt(focus.track_count / maxTracks) +
        (focusDegree / maxDegree) * 4,
      degree: focusDegree,
    });
    const neighbors = sorted.filter((node) => node.key !== focusKey);
    neighbors.forEach((node, index) => {
      const angle = index * GOLDEN_ANGLE;
      const spread =
        neighbors.length === 1
          ? 0
          : Math.sqrt((index + 0.7) / (neighbors.length + 0.7));
      const degree = degrees.get(node.key) ?? 0;
      positioned.push({
        ...node,
        x: centerX + Math.cos(angle) * xRadius * spread,
        y: centerY + Math.sin(angle) * yRadius * spread,
        radius:
          8 +
          10 * Math.sqrt(node.track_count / maxTracks) +
          (degree / maxDegree) * 2,
        degree,
      });
    });
  } else {
    sorted.forEach((node, index) => {
      const angle = index * GOLDEN_ANGLE;
      const spread =
        index === 0 || sorted.length === 1
          ? 0
          : Math.sqrt(index / (sorted.length - 1));
      const degree = degrees.get(node.key) ?? 0;
      positioned.push({
        ...node,
        x: centerX + Math.cos(angle) * xRadius * spread,
        y: centerY + Math.sin(angle) * yRadius * spread,
        radius:
          8 +
          11 * Math.sqrt(node.track_count / maxTracks) +
          (degree / maxDegree) * 2,
        degree,
      });
    });
  }

  const byKey = new Map(positioned.map((node) => [node.key, node]));
  return { nodes: positioned, byKey };
}

function shortName(name: string): string {
  return name.length > 22 ? `${name.slice(0, 20)}…` : name;
}

export function Graph() {
  const navigate = useAnimatedAppNavigate();
  const enabled = useGraphStore((state) => state.enabled);
  const fetchArtistTracks = useStore((state) => state.fetchArtistTracks);
  const setLibraryView = useStore((state) => state.setLibraryView);
  const [data, setData] = useState<ArtistGraphData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [mode, setMode] = useState<GraphMode>("full");
  const [focusKey, setFocusKey] = useState<string | null>(null);
  const [focusLimit, setFocusLimit] = useState(DEFAULT_FOCUS_LIMIT);
  const [edgeStrength, setEdgeStrength] = usePersistedUiState(
    "stars-graph-edge-strength-v1",
    2,
    (value) => {
      if (typeof value !== "number" || !Number.isFinite(value)) return 2;
      return Math.min(5, Math.max(1, Math.round(value)));
    },
  );
  const [selectedKey, setSelectedKey] = useState<string | null>(null);
  const [hoveredKey, setHoveredKey] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const [searchNotice, setSearchNotice] = useState("");
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [viewport, setViewport] = useState({ x: 0, y: 0, zoom: 1 });
  const [dragging, setDragging] = useState(false);
  const [canvasSize, setCanvasSize] = useState({ width: 900, height: 560 });
  const canvasRef = useRef<HTMLDivElement>(null);
  const svgRef = useRef<SVGSVGElement>(null);
  const dragRef = useRef<{
    pointerX: number;
    pointerY: number;
    originX: number;
    originY: number;
  } | null>(null);

  useEffect(() => {
    if (!enabled) return;
    let cancelled = false;
    setLoading(true);
    setError("");
    void libraryArtistGraph()
      .then((graph) => {
        if (!cancelled) setData(graph);
      })
      .catch((reason: unknown) => {
        if (!cancelled) {
          setError(reason instanceof Error ? reason.message : String(reason));
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [enabled]);

  useEffect(() => {
    if (!data) return;
    const maxWeight = Math.max(
      1,
      Math.min(5, Math.max(...data.edges.map((edge) => edge.weight), 1)),
    );
    setEdgeStrength((current) => Math.min(current, maxWeight));
  }, [data]);

  useEffect(() => {
    const element = canvasRef.current;
    if (!element) return;
    const observer = new ResizeObserver((entries) => {
      const rect = entries[0]?.contentRect;
      if (rect && rect.width > 0 && rect.height > 0) {
        setCanvasSize({ width: rect.width, height: rect.height });
      }
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    const element = svgRef.current;
    if (!element) return;
    const onWheel = (event: WheelEvent) => {
      event.preventDefault();
      const rect = element.getBoundingClientRect();
      const pointerX = event.clientX - rect.left;
      const pointerY = event.clientY - rect.top;
      setViewport((current) => {
        const nextZoom = clamp(
          current.zoom * (event.deltaY < 0 ? 1.12 : 1 / 1.12),
          0.35,
          3.2,
        );
        const ratio = nextZoom / current.zoom;
        return {
          zoom: nextZoom,
          x: pointerX - (pointerX - current.x) * ratio,
          y: pointerY - (pointerY - current.y) * ratio,
        };
      });
    };
    element.addEventListener("wheel", onWheel, { passive: false });
    return () => element.removeEventListener("wheel", onWheel);
  }, [data, loading, error, enabled]);

  const visible = useMemo(
    () =>
      data
        ? buildVisibleGraph(data, edgeStrength, mode, focusKey, focusLimit)
        : null,
    [data, edgeStrength, mode, focusKey, focusLimit],
  );
  const layout = useMemo(
    () =>
      visible
        ? layoutGraph(
            visible.nodes,
            visible.edges,
            canvasSize.width,
            canvasSize.height,
            mode === "focus" ? focusKey : null,
          )
        : { nodes: [], byKey: new Map() },
    [visible, canvasSize.width, canvasSize.height, mode, focusKey],
  );
  const selectedNode = data?.nodes.find((node) => node.key === selectedKey);
  const activeKey = hoveredKey ?? selectedKey;
  const selectedEdges = useMemo(() => {
    if (!data || !selectedKey) return [];
    return data.edges
      .filter(
        (edge) => edge.source === selectedKey || edge.target === selectedKey,
      )
      .sort((a, b) => b.weight - a.weight);
  }, [data, selectedKey]);
  const selectedNeighbors = useMemo(() => {
    if (!data || !selectedKey) return [];
    const nodeByKey = new Map(data.nodes.map((node) => [node.key, node]));
    return selectedEdges
      .map((edge) => {
        const neighborKey =
          edge.source === selectedKey ? edge.target : edge.source;
        return {
          node: nodeByKey.get(neighborKey),
          edge,
        };
      })
      .filter(
        (entry): entry is { node: ArtistGraphNode; edge: ArtistGraphEdge } =>
          Boolean(entry.node),
      )
      .slice(0, 12);
  }, [data, selectedKey, selectedEdges]);

  const resetView = () => {
    setViewport({ x: 0, y: 0, zoom: 1 });
  };

  const focusOn = (key: string) => {
    setMode("focus");
    setFocusKey(key);
    setFocusLimit(DEFAULT_FOCUS_LIMIT);
    setSelectedKey(key);
    setViewport({ x: 0, y: 0, zoom: 1 });
  };

  const showFullGraph = () => {
    setMode("full");
    setFocusKey(null);
    setFocusLimit(DEFAULT_FOCUS_LIMIT);
    resetView();
  };

  const openArtist = async (name: string) => {
    try {
      await fetchArtistTracks(name);
      setLibraryView("artists");
      navigate("/library");
    } catch (reason) {
      console.error("Could not open artist from graph", reason);
      setSearchNotice(
        reason instanceof Error ? reason.message : String(reason),
      );
    }
  };

  const submitSearch = () => {
    const query = search.trim().toLowerCase();
    if (!query || !data) return;
    const exact = data.nodes.find((node) => node.name.toLowerCase() === query);
    const match =
      exact ??
      data.nodes.find((node) => node.name.toLowerCase().includes(query));
    if (!match) {
      setSearchNotice("No matching artist");
      return;
    }
    setSearchNotice("");
    focusOn(match.key);
  };

  const startPan = (event: ReactPointerEvent<SVGSVGElement>) => {
    if (event.button !== 0) return;
    if ((event.target as Element).closest(".graph-node")) return;
    dragRef.current = {
      pointerX: event.clientX,
      pointerY: event.clientY,
      originX: viewport.x,
      originY: viewport.y,
    };
    setDragging(true);
    event.currentTarget.setPointerCapture(event.pointerId);
  };

  const movePan = (event: ReactPointerEvent<SVGSVGElement>) => {
    const drag = dragRef.current;
    if (!drag) return;
    setViewport((current) => ({
      ...current,
      x: drag.originX + event.clientX - drag.pointerX,
      y: drag.originY + event.clientY - drag.pointerY,
    }));
  };

  const endPan = (event: ReactPointerEvent<SVGSVGElement>) => {
    if (!dragRef.current) return;
    dragRef.current = null;
    setDragging(false);
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
  };

  if (!enabled) {
    return (
      <div className="graph-page graph-page-disabled">
        <div className="graph-empty-card">
          <Network size={42} />
          <h1>Library Graph is disabled</h1>
          <p>
            Enable the experimental Library Graph in Settings to map artist
            collaborations from your local metadata.
          </p>
          <button
            type="button"
            className="settings-button primary"
            onClick={() => navigate("/settings")}
          >
            Open Settings
          </button>
        </div>
      </div>
    );
  }

  const hasGraph = Boolean(data && data.nodes.length && data.edges.length);
  const maxEdgeWeight =
    data?.edges.reduce((maximum, edge) => Math.max(maximum, edge.weight), 1) ??
    1;

  const focusNode = data?.nodes.find((node) => node.key === focusKey);
  const sceneKey = `${mode}-${focusKey ?? "all"}-${focusLimit}-${edgeStrength}-${visible?.nodes.length ?? 0}-${visible?.edges.length ?? 0}`;
  const highlightedKeys = useMemo(() => {
    if (!activeKey || !visible) return null;
    const keys = new Set<string>([activeKey]);
    for (const edge of visible.edges) {
      if (edge.source === activeKey) keys.add(edge.target);
      if (edge.target === activeKey) keys.add(edge.source);
    }
    return keys;
  }, [activeKey, visible]);

  return (
    <div className="graph-view">
      <div
        className={`graph-canvas-frame${dragging ? " is-panning" : ""}`}
        ref={canvasRef}
      >
        {loading && <div className="graph-state">Building the graph…</div>}
        {!loading && error && (
          <div className="graph-state is-error">
            <strong>Could not build the graph</strong>
            <span>{error}</span>
          </div>
        )}
        {!loading && !error && !hasGraph && (
          <div className="graph-state">
            <Network size={34} />
            <strong>No shared artist credits yet</strong>
            <span>
              Artists appear here when tracks credit more than one artist.
            </span>
          </div>
        )}
        {!loading && !error && hasGraph && (
          <svg
            ref={svgRef}
            className="graph-svg"
            viewBox={`0 0 ${canvasSize.width} ${canvasSize.height}`}
            onPointerDown={startPan}
            onPointerMove={movePan}
            onPointerUp={endPan}
            onPointerCancel={endPan}
          >
            <g
              transform={`translate(${viewport.x} ${viewport.y}) scale(${viewport.zoom})`}
            >
              <g key={sceneKey} className="graph-scene">
                {visible?.edges.map((edge, edgeIndex) => {
                  const source = layout.byKey.get(edge.source);
                  const target = layout.byKey.get(edge.target);
                  if (!source || !target) return null;
                  const active =
                    activeKey === edge.source || activeKey === edge.target;
                  const weightRatio = edge.weight / Math.max(1, maxEdgeWeight);
                  const length = Math.hypot(
                    target.x - source.x,
                    target.y - source.y,
                  );
                  return (
                    <line
                      key={`${edge.source}-${edge.target}`}
                      className={`graph-edge${active ? " is-active" : ""}`}
                      x1={source.x}
                      y1={source.y}
                      x2={target.x}
                      y2={target.y}
                      strokeWidth={
                        active
                          ? 1.2 + weightRatio * 1.8
                          : 0.6 + weightRatio * 0.8
                      }
                      strokeOpacity={
                        activeKey
                          ? active
                            ? 0.62 + weightRatio * 0.24
                            : 0.045
                          : 0.1 + weightRatio * 0.16
                      }
                      style={
                        {
                          strokeDasharray: length,
                          "--graph-edge-length": length,
                          animationDelay: `${Math.min(edgeIndex * 2, 320)}ms`,
                        } as CSSProperties
                      }
                    />
                  );
                })}
                {layout.nodes.map((node, nodeIndex) => {
                  const active = activeKey === node.key;
                  const selected = selectedKey === node.key;
                  const dimmed =
                    highlightedKeys !== null && !highlightedKeys.has(node.key);
                  const showLabel =
                    viewport.zoom >= 0.72 ||
                    active ||
                    selected ||
                    (mode === "focus" && focusKey === node.key);
                  return (
                    <g
                      key={node.key}
                      className={`graph-node${active ? " is-active" : ""}${selected ? " is-selected" : ""}${dimmed ? " is-dimmed" : ""}`}
                      transform={`translate(${node.x} ${node.y})`}
                      onPointerDown={(event) => event.stopPropagation()}
                      onPointerEnter={() => setHoveredKey(node.key)}
                      onPointerLeave={() => setHoveredKey(null)}
                      onClick={(event) => {
                        event.stopPropagation();
                        setSelectedKey(node.key);
                        setSettingsOpen(false);
                      }}
                      onDoubleClick={(event) => {
                        event.stopPropagation();
                        void openArtist(node.name);
                      }}
                    >
                      <g
                        className="graph-node-pop"
                        style={{
                          animationDelay: `${Math.min(nodeIndex * 6, 360)}ms`,
                        }}
                      >
                        <circle
                          className="graph-node-halo"
                          r={node.radius + 5}
                        />
                        <circle className="graph-node-core" r={node.radius} />
                        {showLabel && (
                          <text
                            x={
                              node.x > canvasSize.width / 2
                                ? -(node.radius + 7)
                                : node.radius + 7
                            }
                            y={4}
                            textAnchor={
                              node.x > canvasSize.width / 2 ? "end" : "start"
                            }
                          >
                            {shortName(node.name)}
                          </text>
                        )}
                      </g>
                    </g>
                  );
                })}
              </g>
            </g>
          </svg>
        )}

        <div
          className="graph-overlay-top"
          onPointerDown={(event) => event.stopPropagation()}
          onClick={(event) => event.stopPropagation()}
        >
          <div className="graph-overlay-brand">
            <span
              className={`graph-mode-pill ${mode === "focus" ? "is-local" : "is-global"}`}
            >
              {mode === "focus" ? "Local Graph" : "Global Graph"}
            </span>
            {mode === "focus" && focusNode && (
              <span className="graph-status-pill graph-status-pill-soft">
                Focused on {focusNode.name}
              </span>
            )}
          </div>
          <div className="graph-overlay-actions">
            <button
              type="button"
              className={`graph-icon-btn${settingsOpen ? " active" : ""}`}
              onClick={() => {
                setSettingsOpen((open) => !open);
                setSelectedKey(null);
              }}
              aria-label="Toggle graph settings"
              title="Graph settings"
            >
              <SlidersHorizontal size={16} />
            </button>
          </div>
        </div>

        {!selectedKey && !settingsOpen && hasGraph && (
          <div
            className="graph-overlay-hint"
            onPointerDown={(event) => event.stopPropagation()}
            onClick={(event) => event.stopPropagation()}
          >
            Drag to pan, scroll to zoom, hover to trace connections, click a
            node to inspect it.
          </div>
        )}

        {settingsOpen && (
          <aside
            className="graph-settings-panel"
            onPointerDown={(event) => event.stopPropagation()}
            onClick={(event) => event.stopPropagation()}
          >
            <div className="graph-flyout-head">
              <div>
                <div className="graph-panel-eyebrow">SETTINGS</div>
                <h3>{mode === "focus" ? "Local Graph" : "Global Graph"}</h3>
              </div>
              <button
                type="button"
                className="graph-icon-btn"
                onClick={() => setSettingsOpen(false)}
                aria-label="Close graph settings"
              >
                <X size={14} />
              </button>
            </div>
            <form
              className="graph-search-panel"
              onSubmit={(event) => {
                event.preventDefault();
                submitSearch();
              }}
            >
              <span className="graph-panel-label">Find an artist</span>
              <div className="graph-search-input">
                <Search size={14} />
                <input
                  data-shortcut-search="true"
                  value={search}
                  onChange={(event) => {
                    setSearch(event.target.value);
                    setSearchNotice("");
                  }}
                  placeholder="Search the graph…"
                  aria-label="Find an artist in the graph"
                />
              </div>
            </form>
            <div
              className="graph-mode-toggle"
              role="group"
              aria-label="Graph scope"
            >
              <button
                type="button"
                className={mode === "full" ? "active" : ""}
                onClick={showFullGraph}
              >
                Full Graph
              </button>
              <button
                type="button"
                className={mode === "focus" ? "active" : ""}
                disabled={!selectedKey && !focusKey}
                onClick={() => {
                  const key = selectedKey ?? focusKey;
                  if (key) focusOn(key);
                }}
              >
                Local Graph
              </button>
            </div>
            <label className="graph-settings-strength">
              <span>Edge strength</span>
              <div>
                <input
                  type="range"
                  min={1}
                  max={Math.max(1, Math.min(5, maxEdgeWeight))}
                  step={1}
                  value={edgeStrength}
                  onChange={(event) =>
                    setEdgeStrength(Number(event.target.value))
                  }
                />
                <strong>{edgeStrength}+</strong>
              </div>
            </label>
            <div className="graph-settings-actions">
              <button type="button" onClick={resetView}>
                <RotateCcw size={13} /> Center graph
              </button>
            </div>
            <p className="graph-settings-note">
              Edge strength sets the minimum number of shared tracks needed for
              a visible link. Everything is built from local credits.
            </p>
          </aside>
        )}

        {selectedNode && !settingsOpen && (
          <aside
            className="graph-inspector-panel"
            onPointerDown={(event) => event.stopPropagation()}
            onClick={(event) => event.stopPropagation()}
          >
            <div className="graph-flyout-head">
              <div>
                <div className="graph-panel-eyebrow">ARTIST</div>
                <h3>{selectedNode.name}</h3>
              </div>
              <button
                type="button"
                className="graph-icon-btn"
                onClick={() => setSelectedKey(null)}
                aria-label="Close artist inspector"
              >
                <X size={14} />
              </button>
            </div>
            <div className="graph-inspector-stats">
              <div className="graph-inspector-stat">
                <strong>{selectedNode.track_count}</strong>
                <span>Tracks</span>
              </div>
              <div className="graph-inspector-stat">
                <strong>{selectedEdges.length}</strong>
                <span>Collaborators</span>
              </div>
            </div>
            <div className="graph-inspector-actions">
              <button type="button" onClick={() => focusOn(selectedNode.key)}>
                <Focus size={13} /> Local Graph
              </button>
              <button
                type="button"
                onClick={() => void openArtist(selectedNode.name)}
              >
                <ExternalLink size={13} /> Open in Library
              </button>
            </div>
            {selectedNeighbors.length > 0 ? (
              <div className="graph-connections">
                <h3>Top collaborators</h3>
                {selectedNeighbors.map(({ node, edge }) => (
                  <button
                    key={node.key}
                    type="button"
                    onClick={() => {
                      setSelectedKey(node.key);
                      setHoveredKey(node.key);
                    }}
                  >
                    <span>{node.name}</span>
                    <strong>{edge.weight}</strong>
                  </button>
                ))}
                {selectedEdges[0]?.sample_tracks.length ? (
                  <div className="graph-samples">
                    <h3>Shared tracks</h3>
                    {selectedEdges[0].sample_tracks.map((track) => (
                      <span key={track}>{track}</span>
                    ))}
                  </div>
                ) : null}
              </div>
            ) : (
              <p className="graph-inspector-empty">
                This artist has no visible collaborations at the current edge
                strength.
              </p>
            )}
          </aside>
        )}

        {hasGraph && (
          <div
            className="graph-overlay-bottom"
            onPointerDown={(event) => event.stopPropagation()}
            onClick={(event) => event.stopPropagation()}
          >
            <span className="graph-status-pill">
              Artists {visible?.nodes.length ?? 0}
            </span>
            <span className="graph-status-pill">
              Edges {visible?.edges.length ?? 0}
            </span>
            {mode === "focus" && (
              <span className="graph-status-pill">
                Local breadth {focusLimit}
              </span>
            )}
            {visible?.usedFallback && (
              <span className="graph-status-pill graph-status-pill-accent">
                Showing {visible.threshold}+ links because the filter hid
                everything.
              </span>
            )}
            {visible?.capped && (
              <span className="graph-status-pill">
                Top {MAX_VISIBLE_NODES} artists
              </span>
            )}
            {searchNotice && (
              <span className="graph-status-pill graph-status-pill-warning">
                {searchNotice}
              </span>
            )}
            {mode === "focus" && visible && visible.hiddenNeighbors > 0 && (
              <button
                type="button"
                className="graph-status-pill graph-status-pill-button"
                onClick={() =>
                  setFocusLimit((limit) => limit + FOCUS_LIMIT_STEP)
                }
              >
                Show More ({visible.hiddenNeighbors})
              </button>
            )}
            {mode === "focus" && (
              <button
                type="button"
                className="graph-status-pill graph-status-pill-button"
                onClick={showFullGraph}
              >
                <Maximize2 size={12} /> Show Full Graph
              </button>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
