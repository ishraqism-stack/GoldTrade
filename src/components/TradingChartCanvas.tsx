import React, { useEffect, useRef, useState, useCallback } from 'react';
import {
  computeChartLayout,
  hitTestZone,
  indexToX,
  xToIndex,
  yToPrice
} from '../engine/chartMath';
import {
  renderTradingChart,
  type ActiveMeasure,
  type CrosshairState
} from '../engine/chartRenderer';
import {
  STRATEGY_META,
  type Candle,
  type ChartViewport,
  type DrawingTool,
  type StrategyType,
  type StrategyZone,
  type Timeframe,
  type UserDrawing
} from '../engine/types';

interface TradingChartCanvasProps {
  candles: Candle[];
  timeframe: Timeframe;
  viewport: ChartViewport;
  onViewportChange: React.Dispatch<React.SetStateAction<ChartViewport>>;
  zones: StrategyZone[];
  visibleStrategies: Record<StrategyType, boolean>;
  selectedZoneId: string | null;
  onSelectZone: (zoneId: string | null) => void;
  activeTool: DrawingTool;
  onToolReset: () => void;
  userDrawings: UserDrawing[];
  onAddDrawing: (drawing: Omit<UserDrawing, 'id'>) => void;
  showLabels: boolean;
}

export const TradingChartCanvas: React.FC<TradingChartCanvasProps> = ({
  candles,
  timeframe,
  viewport,
  onViewportChange,
  zones,
  visibleStrategies,
  selectedZoneId,
  onSelectZone,
  activeTool,
  onToolReset,
  userDrawings,
  onAddDrawing,
  showLabels
}) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [size, setSize] = useState({ width: 960, height: 640 });
  const [crosshair, setCrosshair] = useState<CrosshairState | null>(null);
  const [hoveredZone, setHoveredZone] = useState<StrategyZone | null>(null);
  const [draftDrawing, setDraftDrawing] = useState<Omit<UserDrawing, 'id'> | null>(null);
  const [activeMeasure, setActiveMeasure] = useState<ActiveMeasure | null>(null);

  // Keep latest computed price bounds for pointer math without extra state loops
  const renderMetaRef = useRef({
    priceMin: 2600,
    priceMax: 2760,
    layout: computeChartLayout(960, 640)
  });

  // Drag interaction state ref
  const dragRef = useRef<
    | {
        mode: 'pan';
        startX: number;
        startRightOffset: number;
        moved: boolean;
      }
    | {
        mode: 'yscale';
        startY: number;
        startMin: number;
        startMax: number;
      }
    | {
        mode: 'draw' | 'measure';
        startIndex: number;
        startPrice: number;
      }
    | null
  >(null);

  // Observe container resize
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const updateSize = () => {
      const rect = el.getBoundingClientRect();
      if (rect.width > 0 && rect.height > 0) {
        setSize({ width: Math.floor(rect.width), height: Math.floor(rect.height) });
      }
    };
    updateSize();
    const ro = new ResizeObserver(updateSize);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // On-demand canvas redraw whenever inputs change
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const targetW = Math.floor(size.width * dpr);
    const targetH = Math.floor(size.height * dpr);
    if (canvas.width !== targetW || canvas.height !== targetH) {
      canvas.width = targetW;
      canvas.height = targetH;
    }

    const res = renderTradingChart({
      ctx,
      width: size.width,
      height: size.height,
      dpr,
      candles,
      timeframe,
      viewport,
      zones,
      visibleStrategies,
      selectedZoneId,
      hoveredZoneId: hoveredZone?.id ?? null,
      crosshair,
      userDrawings,
      draftDrawing,
      activeMeasure,
      showLabels
    });

    renderMetaRef.current = res;
  }, [
    size,
    candles,
    timeframe,
    viewport,
    zones,
    visibleStrategies,
    selectedZoneId,
    hoveredZone,
    crosshair,
    userDrawings,
    draftDrawing,
    activeMeasure,
    showLabels
  ]);

  const getPointerCoords = useCallback((e: React.PointerEvent<HTMLCanvasElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    return {
      x: e.clientX - rect.left,
      y: e.clientY - rect.top
    };
  }, []);

  const handlePointerDown = useCallback(
    (e: React.PointerEvent<HTMLCanvasElement>) => {
      if (e.button !== 0) return;
      const { x, y } = getPointerCoords(e);
      const { layout, priceMin, priceMax } = renderMetaRef.current;

      e.currentTarget.setPointerCapture(e.pointerId);

      // Dragging on right Price Axis scales Y vertically
      if (x >= layout.plotLeft + layout.plotWidth) {
        dragRef.current = {
          mode: 'yscale',
          startY: y,
          startMin: priceMin,
          startMax: priceMax
        };
        return;
      }

      if (y >= layout.plotTop + layout.plotHeight) return;

      const idx = Math.round(xToIndex(x, viewport, layout));
      const price = Math.round(yToPrice(y, priceMin, priceMax, layout) * 100) / 100;

      if (activeTool === 'measure') {
        dragRef.current = { mode: 'measure', startIndex: idx, startPrice: price };
        setActiveMeasure({ startIndex: idx, startPrice: price, endIndex: idx, endPrice: price });
        return;
      }

      if (activeTool === 'trendline' || activeTool === 'zone') {
        dragRef.current = { mode: 'draw', startIndex: idx, startPrice: price };
        setDraftDrawing({
          tool: activeTool,
          timeframe,
          startIndex: idx,
          startPrice: price,
          endIndex: idx,
          endPrice: price,
          label: activeTool === 'trendline' ? 'User Trendline' : 'User Zone'
        });
        return;
      }

      // Default crosshair mode: start pan
      dragRef.current = {
        mode: 'pan',
        startX: x,
        startRightOffset: viewport.rightOffsetIndex,
        moved: false
      };
    },
    [activeTool, getPointerCoords, timeframe, viewport]
  );

  const handlePointerMove = useCallback(
    (e: React.PointerEvent<HTMLCanvasElement>) => {
      const { x, y } = getPointerCoords(e);
      const { layout, priceMin, priceMax } = renderMetaRef.current;
      const drag = dragRef.current;

      if (drag) {
        if (drag.mode === 'pan') {
          const dx = x - drag.startX;
          if (Math.abs(dx) > 3) drag.moved = true;
          const deltaBars = dx / viewport.barSpacing;
          const nextRight = Math.max(
            12,
            Math.min(candles.length + 45, drag.startRightOffset - deltaBars)
          );
          onViewportChange((prev) => ({
            ...prev,
            rightOffsetIndex: nextRight
          }));
        } else if (drag.mode === 'yscale') {
          const dy = y - drag.startY;
          const factor = Math.exp(dy * 0.005);
          const mid = (drag.startMin + drag.startMax) / 2;
          const half = Math.max(2, ((drag.startMax - drag.startMin) / 2) * factor);
          onViewportChange((prev) => ({
            ...prev,
            manualPriceMin: mid - half,
            manualPriceMax: mid + half
          }));
        } else if (drag.mode === 'measure') {
          const idx = Math.round(xToIndex(x, viewport, layout));
          const price = Math.round(yToPrice(y, priceMin, priceMax, layout) * 100) / 100;
          setActiveMeasure({
            startIndex: drag.startIndex,
            startPrice: drag.startPrice,
            endIndex: idx,
            endPrice: price
          });
        } else if (drag.mode === 'draw' && (activeTool === 'trendline' || activeTool === 'zone')) {
          const idx = Math.round(xToIndex(x, viewport, layout));
          const price = Math.round(yToPrice(y, priceMin, priceMax, layout) * 100) / 100;
          setDraftDrawing({
            tool: activeTool,
            timeframe,
            startIndex: drag.startIndex,
            startPrice: drag.startPrice,
            endIndex: idx,
            endPrice: price,
            label: activeTool === 'trendline' ? 'User Trendline' : 'User Zone'
          });
        }
      }

      // Crosshair & Zone hover detection inside plot
      if (
        x >= layout.plotLeft &&
        x <= layout.plotLeft + layout.plotWidth &&
        y >= layout.plotTop &&
        y <= layout.plotTop + layout.plotHeight
      ) {
        const rawIdx = xToIndex(x, viewport, layout);
        const snappedIdx = Math.max(0, Math.min(candles.length - 1, Math.round(rawIdx)));
        const snappedX = indexToX(snappedIdx, viewport, layout);
        const price = yToPrice(y, priceMin, priceMax, layout);

        setCrosshair({ x: snappedX, y, index: snappedIdx, price });

        if (!drag) {
          const visibleList = zones.filter((z) => visibleStrategies[z.type]);
          const hit = hitTestZone(
            x,
            y,
            visibleList,
            candles.length,
            viewport,
            layout,
            priceMin,
            priceMax
          );
          setHoveredZone(hit);
        }
      } else {
        setCrosshair(null);
        setHoveredZone(null);
      }
    },
    [
      activeTool,
      candles.length,
      getPointerCoords,
      onViewportChange,
      timeframe,
      viewport,
      visibleStrategies,
      zones
    ]
  );

  const handlePointerUp = useCallback(
    (e: React.PointerEvent<HTMLCanvasElement>) => {
      const drag = dragRef.current;
      dragRef.current = null;
      if (e.currentTarget.hasPointerCapture(e.pointerId)) {
        e.currentTarget.releasePointerCapture(e.pointerId);
      }

      if (!drag) return;

      if (drag.mode === 'pan' && !drag.moved) {
        // Click without dragging: select strategy zone under cursor (or clear selection)
        const { x, y } = getPointerCoords(e);
        const { layout, priceMin, priceMax } = renderMetaRef.current;
        const visibleList = zones.filter((z) => visibleStrategies[z.type]);
        const hit = hitTestZone(
          x,
          y,
          visibleList,
          candles.length,
          viewport,
          layout,
          priceMin,
          priceMax
        );
        onSelectZone(hit ? hit.id : null);
      } else if (drag.mode === 'draw' && draftDrawing) {
        if (
          Math.abs(draftDrawing.endIndex - draftDrawing.startIndex) >= 1 ||
          Math.abs(draftDrawing.endPrice - draftDrawing.startPrice) >= 0.5
        ) {
          onAddDrawing(draftDrawing);
        }
        setDraftDrawing(null);
        onToolReset();
      }
    },
    [
      candles.length,
      draftDrawing,
      getPointerCoords,
      onAddDrawing,
      onSelectZone,
      onToolReset,
      viewport,
      visibleStrategies,
      zones
    ]
  );

  const handleDoubleClick = useCallback(
    (e: React.MouseEvent<HTMLCanvasElement>) => {
      const rect = e.currentTarget.getBoundingClientRect();
      const x = e.clientX - rect.left;
      const { layout } = renderMetaRef.current;
      // Double-click on price axis resets auto-scale; double-click on plot clears measurement
      if (x >= layout.plotLeft + layout.plotWidth) {
        onViewportChange((prev) => ({
          ...prev,
          manualPriceMin: null,
          manualPriceMax: null
        }));
      } else {
        setActiveMeasure(null);
      }
    },
    [onViewportChange]
  );

  // Wheel zoom anchored at pointer X
  const handleWheel = useCallback(
    (e: React.WheelEvent<HTMLCanvasElement>) => {
      e.preventDefault();
      const rect = e.currentTarget.getBoundingClientRect();
      const x = e.clientX - rect.left;
      const { layout } = renderMetaRef.current;

      onViewportChange((prev) => {
        const anchorIndex = xToIndex(x, prev, layout);
        const zoomFactor = e.deltaY < 0 ? 1.12 : 0.89;
        const nextSpacing = Math.max(3.5, Math.min(34, prev.barSpacing * zoomFactor));
        const pxFromRight = layout.plotLeft + layout.plotWidth - x - nextSpacing * 0.5;
        const nextRightOffset = Math.max(
          10,
          Math.min(candles.length + 50, anchorIndex + pxFromRight / nextSpacing)
        );
        return {
          ...prev,
          barSpacing: nextSpacing,
          rightOffsetIndex: nextRightOffset
        };
      });
    },
    [candles.length, onViewportChange]
  );

  const activeCandle =
    crosshair && candles[crosshair.index]
      ? candles[crosshair.index]
      : candles[candles.length - 1];
  const prevCandle =
    crosshair && crosshair.index > 0
      ? candles[crosshair.index - 1]
      : candles.length > 1
        ? candles[candles.length - 2]
        : activeCandle;

  const delta = activeCandle && prevCandle ? activeCandle.close - prevCandle.close : 0;
  const deltaPct = prevCandle && prevCandle.close ? (delta / prevCandle.close) * 100 : 0;
  const isUp = delta >= 0;

  const cursorClass =
    activeTool === 'trendline' || activeTool === 'zone' || activeTool === 'measure'
      ? 'cursor-crosshair'
      : hoveredZone
        ? 'cursor-pointer'
        : 'cursor-crosshair';

  const activeStrategyKeys = (Object.keys(visibleStrategies) as StrategyType[])
    .filter((k) => visibleStrategies[k])
    .join(',');

  return (
    <div
      ref={containerRef}
      data-testid="trading-chart-container"
      data-timeframe={timeframe}
      data-visible-zones={zones.filter((z) => visibleStrategies[z.type]).length}
      data-active-strategies={activeStrategyKeys}
      className="relative flex-1 w-full h-full overflow-hidden bg-[#0B0E14] select-none"
    >
      {/* Crisp floating OHLCV Legend (Standard TradingView top-left canvas HUD) */}
      {activeCandle && (
        <div className="pointer-events-none absolute top-2 left-3 right-[72px] sm:right-[84px] z-10 flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-xs overflow-hidden">
          <span className="font-semibold text-[#F1F5F9] tracking-tight whitespace-nowrap">
            XAUUSD <span className="text-[#64748B] font-normal">·</span> {timeframe}
          </span>
          <div className="flex items-center gap-2 sm:gap-2.5 font-mono tabular-nums text-[11px] whitespace-nowrap">
            <span className="hidden sm:inline text-[#7A89A0]">
              O <span className="text-[#E2E8F0]">{activeCandle.open.toFixed(2)}</span>
            </span>
            <span className="hidden sm:inline text-[#7A89A0]">
              H <span className="text-[#E2E8F0]">{activeCandle.high.toFixed(2)}</span>
            </span>
            <span className="hidden sm:inline text-[#7A89A0]">
              L <span className="text-[#E2E8F0]">{activeCandle.low.toFixed(2)}</span>
            </span>
            <span className="text-[#7A89A0]">
              <span className="hidden sm:inline">C </span>
              <span className={isUp ? 'text-[#10B981]' : 'text-[#EF4444]'}>{activeCandle.close.toFixed(2)}</span>
            </span>
            <span className={isUp ? 'text-[#10B981]' : 'text-[#EF4444]'}>
              {isUp ? '+' : ''}
              {delta.toFixed(2)} ({isUp ? '+' : ''}
              {deltaPct.toFixed(2)}%)
            </span>
          </div>
        </div>
      )}

      {/* Contextual Hover Tooltip for Strategy Areas */}
      {hoveredZone && crosshair && (
        <div
          className="pointer-events-none absolute z-20 max-w-[260px] rounded border border-[#233044] bg-[#0F141E]/95 px-2.5 py-2 text-[11px] shadow-lg"
          style={{
            left: Math.min(size.width - 340, Math.max(12, crosshair.x + 16)),
            top: Math.min(size.height - 130, Math.max(40, crosshair.y - 16))
          }}
        >
          <div className="flex items-center justify-between gap-2">
            <span
              className="font-semibold"
              style={{ color: STRATEGY_META[hoveredZone.type].textHex }}
            >
              {hoveredZone.label}
            </span>
          </div>
          <div className="mt-1 flex items-center gap-2 font-mono tabular-nums text-[10.5px] text-[#94A3B8]">
            <span>
              Zone {hoveredZone.priceLow.toFixed(2)}–{hoveredZone.priceHigh.toFixed(2)}
            </span>
            <span aria-hidden="true">·</span>
            <span>R:R 1:{hoveredZone.riskReward.toFixed(1)}</span>
          </div>
          <p className="mt-1 text-[#CBD5E1] leading-snug">{hoveredZone.approach} · Click to inspect plan</p>
        </div>
      )}

      {/* Manual Y-scale reset affordance */}
      {viewport.manualPriceMin !== null && (
        <button
          type="button"
          onClick={() =>
            onViewportChange((prev) => ({
              ...prev,
              manualPriceMin: null,
              manualPriceMax: null
            }))
          }
          className="absolute bottom-9 right-22 z-20 rounded border border-[#283548] bg-[#131926]/95 px-2 py-1 text-[11px] font-medium text-[#CBD5E1] hover:border-[#3B82F6] hover:text-white transition-colors"
        >
          Auto Scale
        </button>
      )}

      <canvas
        ref={canvasRef}
        data-testid="xauusd-canvas"
        style={{ width: size.width, height: size.height }}
        className={`block ${cursorClass}`}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerLeave={() => {
          setCrosshair(null);
          setHoveredZone(null);
        }}
        onDoubleClick={handleDoubleClick}
        onWheel={handleWheel}
      />
    </div>
  );
};
