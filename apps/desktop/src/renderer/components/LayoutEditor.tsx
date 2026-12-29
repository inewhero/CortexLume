import { useEffect, useMemo, useRef, useState } from 'react';
import { Circle, Group, Layer, Line, Rect, Shape, Stage, Text } from 'react-konva';
import type { Vec2 } from '@cortexlume/contracts';
import {
  useEditorGrid,
  COARSE_GRID_MM,
  FINE_GRID_MM,
  GRID_MODES,
  type GridMode,
  traceGrid,
  screenFromUv,
  uvFromScreen,
} from '../lib/editorGrid';
import { channelLabelFractions, throughOptodes } from '../lib/channelDrawing';
import { placeIn3D, usePlacement } from '../store/targetPlacement';
import { useProjectStore } from '../store/projectStore';

export { useEditorGrid } from '../lib/editorGrid';

const MAX_ZOOM = 6;

export function LayoutEditor() {
  const placing = usePlacement(state => !!state.job);
  const shellRef = useRef<HTMLDivElement>(null);
  const [stageSize, setStageSize] = useState({ width: 396, height: 370 });
  const { minDistance, maxDistance } = useEditorGrid();
  const setMinDistance = (minDistance: number) => useEditorGrid.setState({ minDistance });
  const setMaxDistance = (maxDistance: number) => useEditorGrid.setState({ maxDistance });
  const [gridColumns, setGridColumns] = useState(5);
  const [gridRows, setGridRows] = useState(3);
  const [gridPitch, setGridPitch] = useState(30);
  const { advanced, mode, spacing, solver } = useEditorGrid();
  const byDistance = solver ? solver === 'range' : mode === 'Square';
  const solverKey = byDistance ? [minDistance, maxDistance].join(':') : 'adjacent';
  // Pair IDs survive renumbering and undo, but each solve generates new ones.
  const [solutions, setSolutions] = useState(() => new Map<string, string>());
  const [diameterDraft, setDiameterDraft] = useState<string | null>(null);
  const [spacingDraft, setSpacingDraft] = useState(String(spacing));
  const [menu, setMenu] = useState<{ point: Vec2; optodeId?: string } | null>(null);
  const [zoom, setZoom] = useState(1);
  const [focusUv, setFocusUv] = useState<Vec2>([0, 0]);
  const [offset, setPan] = useState<Vec2>([0, 0]);
  const gesture = useRef<{
    pointerId: number; startX: number; startY: number; origin: Vec2; point: Vec2; moved: boolean;
  } | null>(null);
  const [editingPairId, setEditingPairId] = useState<string | null>(null);
  const [editingChannel, setEditingChannel] = useState('');
  const [quickMatrixExpanded, setQuickMatrixExpanded] = useState(false);
  const [channelSolverExpanded, setChannelSolverExpanded] = useState(true);
  const [channelIndexExpanded, setChannelIndexExpanded] = useState(false);
  const [layoutNameDraft, setLayoutNameDraft] = useState('');
  const {
    project, activeLayoutId, selectedOptodeId, pastLayouts, futureLayouts, toast,
    selectOptode, addOptode, moveOptode, deleteSelectedOptode,
    generateGrid, reverseOptodeTypes, generatePairs, updatePairChannelNumber,
    undoLayout, redoLayout, continueNumbering, setOptodeRadius, renameActiveLayout,
  } = useProjectStore();
  const layout = project.layouts.find((item) => item.id === activeLayoutId);
  const optodeRadiusMm = project.projectionSettings.optodeRadiusMm ?? 3.6;
  const through = useMemo(() => layout ? throughOptodes(layout) : [], [layout]);
  const fractions = useMemo(() => layout ? channelLabelFractions(layout, through) : new Map<string, number>(), [layout, through]);
  const throughIds = useMemo(() => new Set(through.map(pair => pair.id)), [through]);
  const byId = useMemo(() => new Map(layout?.optodes.map((optode) => [optode.id, optode]) ?? []), [layout]);

  const nearestMm = useMemo(() => {
    const optodes = layout?.optodes ?? [];
    return new Map(optodes.map(({ id, uvMm: [u, v] }) => {
      let nearest = Infinity;
      for (const other of optodes) {
        if (id === other.id) continue;
        nearest = Math.min(nearest, Math.hypot(u - other.uvMm[0], v - other.uvMm[1]));
      }
      return [id, nearest];
    }));
  }, [layout?.optodes]);

  useEffect(() => {
    const element = shellRef.current;
    if (!element) return undefined;
    const observer = new ResizeObserver(([entry]) => {
      if (!entry) return;
      const width = Math.max(300, Math.floor(entry.contentRect.width));
      setStageSize({ width, height: Math.max(330, Math.min(560, Math.round(width * 0.83))) });
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    setSpacingDraft(String(spacing));
    setFocusUv([0, 0]);
    setZoom(1);
    setPan([0, 0]);
    setMenu(null);
    gesture.current = null;
    setSolutions(new Map());
  }, [layout?.id]);

  useEffect(() => {
    setLayoutNameDraft(layout?.name ?? '');
  }, [layout?.id, layout?.name]);

  useEffect(() => {
    if (!menu) return;
    const dismiss = (event: PointerEvent) => {
      if (!shellRef.current?.contains(event.target as Node)) setMenu(null);
    };
    const keyboard = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setMenu(null);
      if (menu.optodeId && (event.key === 'Delete' || event.key === 'Backspace') &&
        !(event.target instanceof HTMLInputElement)) {
        event.preventDefault();
        deleteSelectedOptode();
        setMenu(null);
      }
    };
    document.addEventListener('pointerdown', dismiss);
    document.addEventListener('keydown', keyboard);
    return () => {
      document.removeEventListener('pointerdown', dismiss);
      document.removeEventListener('keydown', keyboard);
    };
  }, [menu, deleteSelectedOptode]);

  const solutionId = layout?.pairs[0]?.id;
  useEffect(() => {
    if (!solutionId) return;
    setSolutions(previous => {
      if (previous.has(solutionId)) return previous;
      const next = new Map(previous);
      next.set(solutionId, solverKey);
      if (next.size > 51) next.delete(next.keys().next().value!);
      return next;
    });
  }, [solutionId, solverKey]);
  if (!layout) return <div className="empty-state">No layout is open.</div>;

  const { width, height } = stageSize;
  const fitPatch = () => {
    const u = layout.optodes.map(o => o.uvMm[0]);
    const v = layout.optodes.map(o => o.uvMm[1]);
    const center = (values: number[]) => values.length ? (Math.min(...values) + Math.max(...values)) / 2 : 0;
    setFocusUv([center(u), center(v)]);
    setZoom(1);
    setPan([0, 0]);
    setMenu(null);
  };
  const ready = !!solutionId && (solutions.get(solutionId) ?? solverKey) === solverKey;
  const invalidRange = byDistance && (minDistance < 1 || maxDistance < minDistance || maxDistance > 100);
  const solve = () => {
    if (byDistance) generatePairs(minDistance, maxDistance);
    else generatePairs();
    fitPatch();
    const state = useProjectStore.getState();
    const solved = state.project.layouts.find(item => item.id === activeLayoutId);
    if (!solved?.pairs.length) {
      setChannelSolverExpanded(true);
      state.setToast('No matching source–detector pairs.');
      return;
    }
    const overlaps = throughOptodes(solved);
    if (overlaps.length) {
      const names = overlaps.map(pair => 'CH' + pair.channelNumber).join(', ');
      state.setToast('Check overlapping channels, ' + names);
    } else if (state.toast?.startsWith('Check overlapping channels, ')) {
      state.setToast(null);
    }
  };
  // Compact tiles need enough space between nodes to show short-channel numbers.
  const dense = layout.gridSpacingMm <= 20 && layout.optodes.length > 1;
  const minimumExtent = dense ? 12 : 45;
  const margin = dense ? layout.gridSpacingMm / 2 : layout.gridSpacingMm;
  const maxU = Math.max(minimumExtent, ...layout.optodes.map((optode) => Math.abs(optode.uvMm[0] - focusUv[0]) + margin));
  const maxV = Math.max(minimumExtent, ...layout.optodes.map((optode) => Math.abs(optode.uvMm[1] - focusUv[1]) + margin));
  const fitScale = Math.min(dense ? 12 : 4, (width / 2 - 24) / maxU, (height / 2 - 24) / maxV);
  const scale = fitScale * zoom;
  const fineGridPx = spacing * scale;
  const pan: Vec2 = [offset[0] - focusUv[0] * scale, offset[1] + focusUv[1] * scale];
  const centerX = width / 2 + pan[0];
  const centerY = height / 2 + pan[1];
  const toScreen = (uv: Vec2): Vec2 => {
    const [x, y] = screenFromUv(uv, width, height, scale);
    return [x + pan[0], y + pan[1]];
  };
  const labelAt = (id: string, a: Vec2, b: Vec2): Vec2 => {
    const t = fractions.get(id) ?? 0.5;
    return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
  };
  const gridLines = [];
  if (mode === 'Square') {
    for (let x = centerX % fineGridPx; x <= width; x += fineGridPx) {
      const uMm = Math.round((x - centerX) / fineGridPx) * spacing;
      const coarse = uMm % COARSE_GRID_MM === 0;
      gridLines.push(<Line
        key={`x-${x}`}
        points={[x, 0, x, height]}
        stroke={coarse ? '#c2c8c5' : '#e0e4e1'}
        strokeWidth={coarse ? 0.8 : 0.45}
      />);
    }
    for (let y = centerY % fineGridPx; y <= height; y += fineGridPx) {
      const vMm = Math.round((centerY - y) / fineGridPx) * spacing;
      const coarse = vMm % COARSE_GRID_MM === 0;
      gridLines.push(<Line
        key={`y-${y}`}
        points={[0, y, width, y]}
        stroke={coarse ? '#c2c8c5' : '#e0e4e1'}
        strokeWidth={coarse ? 0.8 : 0.45}
      />);
    }
  } else if (mode !== 'Free') {
    gridLines.push(
      <Shape key={mode} x={centerX} y={centerY} scaleY={-1} stroke="#c2c8c5" strokeWidth={0.6}
        sceneFunc={(context, shape) => {
          context.beginPath();
          traceGrid(mode, width / 2, height / 2, fineGridPx, (x, y, a, b) => {
            context.moveTo(x, y);
            context.lineTo(a, b);
          }, ...pan);
          context.strokeShape(shape);
        }}
      />,
    );
  }

  const pointerUv = (x: number, y: number) =>
    uvFromScreen([x - pan[0], y - pan[1]], width, height, scale, spacing, mode);
  const menuPosition = menu && toScreen(menu.point);
  const insert = (type: 'source' | 'detector') => {
    if (!menu || menu.optodeId) return;
    addOptode(type, menu.point);
    setMenu(null);
  };
  const updatePan = (event: React.PointerEvent) => {
    const drag = gesture.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    const dx = event.clientX - drag.startX;
    const dy = event.clientY - drag.startY;
    if (!drag.moved && Math.hypot(dx, dy) < 4) return;
    drag.moved = true;
    setPan([drag.origin[0] + dx, drag.origin[1] + dy]);
  };

  return (
    <div className="layout-editor-content">
      <section className={`control-block collapsible-control${quickMatrixExpanded ? ' is-expanded' : ' is-collapsed'}`}>
        <button
          type="button"
          className="control-block-title collapsible-control-toggle"
          aria-expanded={quickMatrixExpanded}
          onClick={() => setQuickMatrixExpanded((value) => !value)}
        >
          <span>Quick matrix</span><code>{quickMatrixExpanded ? '−' : '+'}</code>
        </button>
        <div className="collapsible-control-body">
          <div className="parameter-grid three">
            <label><span>Columns</span><input type="number" min={1} max={12} value={gridColumns} onChange={(event) => setGridColumns(Number(event.target.value))} /></label>
            <label><span>Rows</span><input type="number" min={1} max={12} value={gridRows} onChange={(event) => setGridRows(Number(event.target.value))} /></label>
            <label><span>Pitch (mm)</span><input type="number" min={1} max={100} value={gridPitch} onChange={(event) => setGridPitch(Number(event.target.value))} /></label>
          </div>
          <div className="button-row">
            <button onClick={reverseOptodeTypes}>Swap S/D</button>
            <button className="primary" onClick={() => {
              generateGrid(gridColumns, gridRows, gridPitch);
              if (useProjectStore.getState().project !== project) {
                setFocusUv([0, 0]);
                setZoom(1);
                setPan([0, 0]);
                setQuickMatrixExpanded(false);
              }
            }}>Build {gridColumns}×{gridRows}</button>
          </div>
        </div>
      </section>

      <div className="module-summary">
        <div className="layout-name-editor">
          <input
            aria-label="Layout name"
            title={layoutNameDraft}
            value={layoutNameDraft}
            maxLength={80}
            onChange={(event) => setLayoutNameDraft(event.target.value)}
            onBlur={() => {
              renameActiveLayout(layoutNameDraft);
              setLayoutNameDraft(layoutNameDraft.trim() || layout.name);
            }}
            onKeyDown={(event) => {
              if (event.key === 'Enter') event.currentTarget.blur();
              if (event.key === 'Escape') {
                setLayoutNameDraft(layout.name);
                event.currentTarget.blur();
              }
            }}
          />
          <span>{layout.optodes.length} optodes　{layout.pairs.length} channels</span>
        </div>
        <div className="history-controls">
          <div className="zoom-controls">
            <button onClick={() => setZoom((value) => Math.max(0.6, value / 1.16))} title="Zoom out">−</button>
            <button className="zoom-value" onClick={fitPatch} title="Fit view">{Math.round(zoom * 100)}%</button>
            <button onClick={() => setZoom((value) => Math.min(MAX_ZOOM, value * 1.16))} title="Zoom in">+</button>
          </div>
          <button disabled={pastLayouts.length === 0} onClick={undoLayout} title="Undo">↶</button>
          <button disabled={futureLayouts.length === 0} onClick={redoLayout} title="Redo">↷</button>
        </div>
      </div>

      <div className="konva-shell" ref={shellRef}
        onPointerMove={updatePan}
        onPointerUp={event => {
          const drag = gesture.current;
          if (!drag || drag.pointerId !== event.pointerId) return;
          updatePan(event);
          gesture.current = null;
          if (drag.moved) return;
          selectOptode(null);
          const existing = layout.optodes.find(o => Math.hypot(o.uvMm[0] - drag.point[0], o.uvMm[1] - drag.point[1]) < 1e-6);
          if (existing) {
            selectOptode(existing.id);
            setMenu({ point: existing.uvMm, optodeId: existing.id });
          } else setMenu({ point: drag.point });
        }}
        onLostPointerCapture={event => {
          if (gesture.current?.pointerId === event.pointerId) gesture.current = null;
        }}>
        <Stage width={width} height={height} onWheel={(event) => {
          setMenu(null);
          event.evt.preventDefault();
          setZoom((value) => Math.max(0.6, Math.min(MAX_ZOOM, value * (event.evt.deltaY > 0 ? 0.9 : 1.1))));
        }} onPointerDown={({ target, evt }) => {
          setMenu(null);
          const stage = target.getStage();
          if (!stage || target !== stage || evt.button !== 0 || gesture.current) return;
          const point = stage.getPointerPosition();
          if (!point) return;
          shellRef.current?.setPointerCapture(evt.pointerId);
          gesture.current = {
            pointerId: evt.pointerId, startX: evt.clientX, startY: evt.clientY,
            origin: offset, point: pointerUv(point.x, point.y), moved: false,
          };
        }}>
          <Layer listening={false}>
            <Rect width={width} height={height} fill="#f4f5f3" />
            {gridLines}
            <Line points={[centerX, 0, centerX, height]} stroke="#7e878e" strokeWidth={1} />
            <Line points={[0, centerY, width, centerY]} stroke="#7e878e" strokeWidth={1} />
          </Layer>
          <Layer>
            {layout.pairs.map((pair) => {
              const source = byId.get(pair.sourceId);
              const detector = byId.get(pair.detectorId);
              if (!source || !detector) return null;
              const a = toScreen(source.uvMm);
              const b = toScreen(detector.uvMm);
              const overlapping = throughIds.has(pair.id);
              const compactLabel = fractions.has(pair.id) && (pair.channelNumber ?? 0) < 10;
              const halfWidth = compactLabel ? 6 : 10;
              const halfHeight = compactLabel ? 5.5 : 7;
              const [labelX, labelY] = labelAt(pair.id, a, b);
              const showNumber = Math.hypot(a[0] - b[0], a[1] - b[1]) >= 44;
              return (
                <Group key={pair.id} onClick={event => {
                  if (event.evt.button !== 0) return;
                  // Opening on mousedown lets the canvas immediately blur the new input.
                  setEditingPairId(pair.id);
                  setEditingChannel(String(pair.channelNumber ?? ''));
                }}>
                  <Line listening={false} points={[...a, ...b]}
                    stroke={overlapping ? '#a4aaa9' : pair.shortChannel ? '#c85c33' : '#667277'}
                    dash={overlapping ? [5, 4] : []} strokeWidth={overlapping ? 2.6 : 1.4} opacity={0.92} />
                  {showNumber && <Rect
                    x={labelX - halfWidth} y={labelY - halfHeight}
                    width={2 * halfWidth} height={2 * halfHeight} fill={overlapping ? '#d3d7d6' : '#eef0ed'} stroke="#7c858a" strokeWidth={0.7}
                  />}
                  {showNumber && <Text
                    x={labelX - halfWidth}
                    y={labelY - halfHeight}
                    width={2 * halfWidth} height={2 * halfHeight} align="center" verticalAlign="middle"
                    text={`${pair.channelNumber ?? '—'}`}
                    fill="#3f484e"
                    fontStyle="bold"
                    fontSize={9}
                  />}
                </Group>
              );
            })}
            {[...layout.optodes].sort((a, b) =>
              Number(a.id === selectedOptodeId) - Number(b.id === selectedOptodeId)
            ).map((optode) => {
              const [x, y] = toScreen(optode.uvMm);
              const selected = optode.id === selectedOptodeId;
              const distance = (nearestMm.get(optode.id) ?? Infinity) * scale;
              const radius = Math.min(12.5, Math.max(1, distance * 0.42));
              const compact = radius * 2 < optode.label.length * 5.5 + 3;
              const labelY = compact ? (y < 30 ? radius + 5 : -radius - 19) : -7;
              const color = optode.type === 'source' ? '#df4b3f' : '#1879a8';
              return (
                <Group
                  key={optode.id}
                  x={x}
                  y={y}
                  draggable
                  dragBoundFunc={(position) => {
                    const snapped = toScreen(pointerUv(position.x, position.y));
                    return { x: snapped[0], y: snapped[1] };
                  }}
                  onMouseDown={(event) => { event.cancelBubble = true; selectOptode(optode.id); }}
                  onClick={event => {
                    if (event.evt.button === 0) setMenu({ point: optode.uvMm, optodeId: optode.id });
                  }}
                  onDragEnd={(event) => moveOptode(
                    optode.id,
                    pointerUv(event.target.x(), event.target.y()),
                  )}
                >
                  {selected && <Circle listening={false} radius={radius + 3.5} stroke="#111718" strokeWidth={1.5} />}
                  <Circle radius={radius} fill={color} stroke="#ffffff" strokeWidth={Math.min(1.5, radius / 4)} />
                  {compact && selected && (
                    <Rect listening={false} x={-14} y={labelY} width={28} height={14} fill={color} />
                  )}
                  {(!compact || selected) && (
                    <Text
                      listening={false} text={optode.label}
                      x={-14} y={labelY} width={28} height={14}
                      align="center" verticalAlign="middle"
                      fill="#ffffff" fontStyle="bold" fontSize={9.5}
                    />
                  )}
                </Group>
              );
            })}
          </Layer>
        </Stage>
        {menu && menuPosition && <div className="canvas-actions" role="group" aria-label="Optode actions"
          style={{ left: Math.max(105, Math.min(width - 105, menuPosition[0])),
            top: Math.max(4, Math.min(height - 40, menuPosition[1] < 59 ? menuPosition[1] + 20 : menuPosition[1] - 55)) }}>
          {menu.optodeId
            ? <button className="remove-point" onClick={() => { deleteSelectedOptode(); setMenu(null); }}>Delete {byId.get(menu.optodeId)?.label}</button>
            : <>
              <button className="add-source" onClick={() => insert('source')}>Add Source</button>
              <button className="add-detector" onClick={() => insert('detector')}>Add Detector</button>
            </>}
        </div>}
        {editingPairId && (() => {
          const pair = layout.pairs.find((item) => item.id === editingPairId);
          const source = pair ? byId.get(pair.sourceId) : undefined;
          const detector = pair ? byId.get(pair.detectorId) : undefined;
          if (!pair || !source || !detector) return null;
          const a = toScreen(source.uvMm);
          const b = toScreen(detector.uvMm);
          const [labelX, labelY] = labelAt(pair.id, a, b);
          const commit = () => {
            updatePairChannelNumber(pair.id, Number(editingChannel) || 1);
            setEditingPairId(null);
          };
          return <input
            className="canvas-channel-input" autoFocus type="number" min={1}
            style={{ left: labelX - 20, top: labelY - 11 }}
            value={editingChannel} onChange={(event) => setEditingChannel(event.target.value)}
            onBlur={commit} onKeyDown={(event) => { if (event.key === 'Enter') commit(); if (event.key === 'Escape') setEditingPairId(null); }}
          />;
        })()}
      </div>

      <div className="editor-actions">
        <button onClick={useProjectStore.getState().saveLayoutToLibrary}>Store patch</button>
        <button className="primary" disabled={placing || !layout.optodes.length || (!ready && invalidRange)}
          onClick={ready ? () => void placeIn3D(layout) : solve}>
          {ready ? 'Place in 3D' : 'Solve Channel'}
        </button>
      </div>

      <section className={`control-block collapsible-control${channelSolverExpanded ? ' is-expanded' : ' is-collapsed'}`}>
        <button
          type="button"
          className="control-block-title collapsible-control-toggle"
          aria-expanded={channelSolverExpanded}
          onClick={() => setChannelSolverExpanded((value) => !value)}
        >
          <span>Channel solver</span><code>{channelSolverExpanded ? '−' : '+'}</code>
        </button>
        <div className="collapsible-control-body">
          <div className="segmented full-width" role="group" aria-label="Channel pairing">
            <button className={!byDistance ? 'active' : ''} aria-pressed={!byDistance}
              onClick={() => useEditorGrid.setState({ solver: 'adjacent' })}>Adjacent S/D</button>
            <button className={byDistance ? 'active' : ''} aria-pressed={byDistance}
              onClick={() => useEditorGrid.setState({ solver: 'range' })}>Distance (mm)</button>
          </div>
          {byDistance && <div className="parameter-grid two solver-range">
            <label><span>Min</span><input type="number" min={1} max={100} value={minDistance} onChange={(event) => setMinDistance(Number(event.target.value))} /></label>
            <label><span>Max</span><input type="number" min={1} max={100} value={maxDistance} onChange={(event) => setMaxDistance(Number(event.target.value))} /></label>
          </div>}
          {byDistance && <div className="button-row">
            <button onClick={() => { setMinDistance(25); setMaxDistance(40); }}>25–40</button>
            <button onClick={() => { setMinDistance(5); setMaxDistance(15); }}>05–15</button>
          </div>}
        </div>
      </section>

      <section className={`control-block collapsible-control${advanced ? ' is-expanded' : ' is-collapsed'}`}>
        <button type="button" className="control-block-title collapsible-control-toggle"
          aria-expanded={advanced} onClick={() => useEditorGrid.setState({ advanced: !advanced })}>
          <span>Advanced</span><code>{advanced ? '−' : '+'}</code>
        </button>
        {advanced && (
          <div className="collapsible-control-body">
            <div className="parameter-grid advanced-fields">
              <label><span>Snap grid</span>
                <select value={mode} onChange={(event) => useEditorGrid.setState({ mode: event.target.value as GridMode, solver: null })}>
                  {GRID_MODES.map((name) => <option key={name}>{name}</option>)}
                </select>
              </label>
              <label><span>Spacing (mm)</span>
                <input type="number" min={2} max={100} step={0.5} disabled={mode === 'Free'}
                  value={spacingDraft} onChange={(event) => {
                    setSpacingDraft(event.target.value);
                    const value = event.target.valueAsNumber;
                    if (Number.isFinite(value)) {
                      useEditorGrid.setState({ spacing: Math.min(100, Math.max(2, value)) });
                    }
                  }}
                  onBlur={() => setSpacingDraft(String(spacing))} />
              </label>
              <label><span>Optode Ø (mm)</span>
                <input type="number" min={2} max={30} step={0.5}
                  aria-label="Optode diameter in millimetres"
                  value={diameterDraft ?? Number((optodeRadiusMm * 2).toFixed(1))}
                  onChange={event => {
                    setDiameterDraft(event.target.value);
                    const diameter = event.target.valueAsNumber;
                    if (diameter >= 2 && diameter <= 30) setOptodeRadius(diameter / 2);
                  }}
                  onBlur={() => setDiameterDraft(null)} />
              </label>
            </div>
            <label className="patch-numbering">
              Continue optode and channel numbering
              <input type="checkbox" checked={continueNumbering}
                onChange={event => useProjectStore.setState({ continueNumbering: event.target.checked })} />
            </label>
          </div>
        )}
      </section>

      <section className={`control-block channel-table-block collapsible-control${channelIndexExpanded ? ' is-expanded' : ' is-collapsed'}`}>
        <button
          type="button"
          className="control-block-title collapsible-control-toggle"
          aria-expanded={channelIndexExpanded}
          onClick={() => setChannelIndexExpanded((value) => !value)}
        >
          <span>Channel index</span>
          <code>{layout.pairs.length}　{channelIndexExpanded ? '−' : '+'}</code>
        </button>
        <div className="collapsible-control-body">
          {toast?.startsWith('Channel number conflict:') && (
            <p className="channel-number-conflict" role="alert">{toast}</p>
          )}
          <div className="channel-table">
            {layout.pairs
              .slice()
              .sort((a, b) => (a.channelNumber ?? 999) - (b.channelNumber ?? 999))
              .map((pair) => (
                <div className="channel-row" key={pair.id}>
                  <label>CH<input type="number" min={1} value={pair.channelNumber ?? ''} onChange={(event) => updatePairChannelNumber(pair.id, Number(event.target.value) || 1)} /></label>
                  <strong>{byId.get(pair.sourceId)?.label}—{byId.get(pair.detectorId)?.label}</strong>
                  <span>{pair.nominalDistanceMm.toFixed(1)} mm</span>
                </div>
              ))}
          </div>
        </div>
      </section>

    </div>
  );
}
