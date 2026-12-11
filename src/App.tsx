import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AlertTriangle, RefreshCw } from 'lucide-react';
import { DrawingRail } from './components/DrawingRail';
import { ReplayBar } from './components/ReplayBar';
import { StrategyInspector } from './components/StrategyInspector';
import { TopToolbar } from './components/TopToolbar';
import { TradingChartCanvas } from './components/TradingChartCanvas';
import {
  applyLiveTickToCandles,
  type LiveMarketBootstrap,
  type LiveSpotQuote
} from './engine/liveMarketParser';
import {
  buildMultiTimeframeContext,
  runStrategyAnalysis
} from './engine/strategyEngine';
import {
  createStrategiesState,
  parseStoredVisibility,
  reconcileSelectedZoneId,
  selectSingleStrategy,
  toggleSoloStrategy,
  toggleStrategyVisibility,
  type StrategyVisibilityMap
} from './engine/strategyVisibility';
import {
  type Candle,
  type ChartViewport,
  type DrawingTool,
  type StrategyType,
  type StrategyZone,
  type Timeframe,
  type UserDrawing
} from './engine/types';

const DRAWINGS_STORAGE_KEY = 'aurum_structure_xauusd_drawings_v1';
const STRATEGIES_STORAGE_KEY = 'aurum_structure_strategies_v1';

const EMPTY_CANDLES: Record<Timeframe, Candle[]> = {
  M15: [],
  H1: [],
  H4: [],
  D1: [],
  W1: []
};

function defaultViewportFor(totalCandles: number, timeframe: Timeframe): ChartViewport {
  const defaultSpacing = timeframe === 'M15' ? 8.5 : timeframe === 'H1' ? 9.5 : 10.5;
  return {
    rightOffsetIndex: Math.max(40, totalCandles + 8),
    barSpacing: defaultSpacing,
    manualPriceMin: null,
    manualPriceMax: null
  };
}

export default function App() {
  const [candlesByTf, setCandlesByTf] = useState<Record<Timeframe, Candle[]>>(EMPTY_CANDLES);
  const [liveQuote, setLiveQuote] = useState<LiveSpotQuote | null>(null);
  const [feedSource, setFeedSource] = useState<string>('');
  const [loading, setLoading] = useState<boolean>(true);
  const [isRefreshing, setIsRefreshing] = useState<boolean>(false);
  const [feedError, setFeedError] = useState<string | null>(null);

  const [timeframe, setTimeframe] = useState<Timeframe>('H4');
  const [visibleStrategies, setVisibleStrategies] = useState<StrategyVisibilityMap>(() => {
    try {
      return parseStoredVisibility(localStorage.getItem(STRATEGIES_STORAGE_KEY));
    } catch {
      return createStrategiesState(true);
    }
  });
  const [showLabels, setShowLabels] = useState(true);
  const [inspectorOpen, setInspectorOpen] = useState(() =>
    typeof window !== 'undefined' ? window.innerWidth >= 1024 : true
  );
  const [selectedZoneId, setSelectedZoneId] = useState<string | null>(null);
  const [activeTool, setActiveTool] = useState<DrawingTool>('crosshair');

  // Replay state
  const [isReplay, setIsReplay] = useState(false);
  const [replayCount, setReplayCount] = useState<number>(180);
  const [replayPlaying, setReplayPlaying] = useState(false);
  const [replaySpeed, setReplaySpeed] = useState<1 | 2>(1);

  const [viewport, setViewport] = useState<ChartViewport>(() =>
    defaultViewportFor(180, 'H4')
  );
  const initialViewportSetRef = useRef(false);

  // User drawings persisted to localStorage
  const [userDrawings, setUserDrawings] = useState<UserDrawing[]>(() => {
    try {
      const saved = localStorage.getItem(DRAWINGS_STORAGE_KEY);
      return saved ? (JSON.parse(saved) as UserDrawing[]) : [];
    } catch {
      return [];
    }
  });

  useEffect(() => {
    try {
      localStorage.setItem(DRAWINGS_STORAGE_KEY, JSON.stringify(userDrawings));
    } catch {
      // Ignore storage quota errors
    }
  }, [userDrawings]);

  useEffect(() => {
    try {
      localStorage.setItem(STRATEGIES_STORAGE_KEY, JSON.stringify(visibleStrategies));
    } catch {
      // Ignore storage quota errors
    }
  }, [visibleStrategies]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setActiveTool('crosshair');
        setSelectedZoneId(null);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  // Fetch full multi-timeframe live XAUUSD candles + live spot quote
  const fetchBootstrap = useCallback(async (isInitial = false) => {
    if (isInitial) setLoading(true);
    else setIsRefreshing(true);

    try {
      const res = await fetch('/api/xauusd/bootstrap', { cache: 'no-store' });
      if (!res.ok) {
        throw new Error(`Market feed returned HTTP ${res.status}`);
      }
      const data = (await res.json()) as LiveMarketBootstrap;
      setCandlesByTf(data.candlesByTf);
      setLiveQuote(data.quote);
      setFeedSource(`${data.quote.source} · ${data.candleSource}`);
      setFeedError(null);

      if (!initialViewportSetRef.current) {
        initialViewportSetRef.current = true;
        const h4Count = data.candlesByTf.H4.length;
        setViewport(defaultViewportFor(h4Count, 'H4'));
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to load real-time XAUUSD feed';
      setFeedError(msg);
    } finally {
      setLoading(false);
      setIsRefreshing(false);
    }
  }, []);

  // Initial load + periodic 60s full candle sync
  useEffect(() => {
    void fetchBootstrap(true);
    const fullSyncTimer = window.setInterval(() => {
      if (document.visibilityState === 'visible') {
        void fetchBootstrap(false);
      }
    }, 60_000);
    return () => window.clearInterval(fullSyncTimer);
  }, [fetchBootstrap]);

  // Real-time 3-second Swissquote Spot XAU/USD Bid/Ask streaming tick poll
  useEffect(() => {
    if (loading || isReplay) return;
    let cancelled = false;

    const pollQuote = async () => {
      if (document.visibilityState !== 'visible') return;
      try {
        const res = await fetch('/api/xauusd/quote', { cache: 'no-store' });
        if (!res.ok || cancelled) return;
        const quote = (await res.json()) as LiveSpotQuote;
        if (cancelled || !Number.isFinite(quote.mid)) return;

        setLiveQuote(quote);
        const tsSec = Math.floor(quote.timestamp / 1000);
        setCandlesByTf((prev) => {
          if (prev.H4.length === 0) return prev;
          return {
            M15: applyLiveTickToCandles(prev.M15, quote.mid, tsSec, 'M15'),
            H1: applyLiveTickToCandles(prev.H1, quote.mid, tsSec, 'H1'),
            H4: applyLiveTickToCandles(prev.H4, quote.mid, tsSec, 'H4'),
            D1: applyLiveTickToCandles(prev.D1, quote.mid, tsSec, 'D1'),
            W1: applyLiveTickToCandles(prev.W1, quote.mid, tsSec, 'W1')
          };
        });
      } catch {
        // Keep current live candles during transient tick glitch
      }
    };

    const tickTimer = window.setInterval(() => {
      void pollQuote();
    }, 3000);

    return () => {
      cancelled = true;
      window.clearInterval(tickTimer);
    };
  }, [loading, isReplay]);

  const mtfContext = useMemo(
    () => buildMultiTimeframeContext(candlesByTf),
    [candlesByTf]
  );

  const fullCandles = candlesByTf[timeframe];
  const activeCandles = useMemo(() => {
    if (!isReplay) return fullCandles;
    return fullCandles.slice(0, Math.max(40, Math.min(fullCandles.length, replayCount)));
  }, [fullCandles, isReplay, replayCount]);

  // Compute strategy analysis on the active live candle slice (Replay-safe!)
  const analysis = useMemo(
    () =>
      runStrategyAnalysis(
        activeCandles,
        timeframe,
        candlesByTf.D1,
        candlesByTf.W1
      ),
    [activeCandles, timeframe, candlesByTf.D1, candlesByTf.W1]
  );

  const strategyCounts = useMemo(() => {
    const counts: Record<StrategyType, number> = {
      RTP: 0,
      LP: 0,
      GRBRK: 0,
      KINK: 0,
      HL_LEVEL: 0,
      TREND_NODE: 0
    };
    for (const z of analysis.zones) {
      counts[z.type] += 1;
    }
    return counts;
  }, [analysis.zones]);

  // Replay timer
  useEffect(() => {
    if (!isReplay || !replayPlaying) return;
    const ms = replaySpeed === 2 ? 320 : 650;
    const timer = window.setInterval(() => {
      setReplayCount((prev) => {
        if (prev >= fullCandles.length) {
          setReplayPlaying(false);
          return fullCandles.length;
        }
        return prev + 1;
      });
    }, ms);
    return () => window.clearInterval(timer);
  }, [isReplay, replayPlaying, replaySpeed, fullCandles.length]);

  // Keep viewport tracking latest bar during replay
  useEffect(() => {
    if (!isReplay) return;
    setViewport((prev) => ({
      ...prev,
      rightOffsetIndex: Math.max(prev.rightOffsetIndex, activeCandles.length + 6)
    }));
  }, [isReplay, activeCandles.length]);

  const handleTimeframeChange = useCallback(
    (nextTf: Timeframe) => {
      setTimeframe(nextTf);
      setSelectedZoneId(null);
      setIsReplay(false);
      setReplayPlaying(false);
      const nextCandles = candlesByTf[nextTf];
      setViewport(defaultViewportFor(nextCandles.length, nextTf));
    },
    [candlesByTf]
  );

  // Clear selectedZoneId automatically if its strategy layer is toggled off
  useEffect(() => {
    setSelectedZoneId((prev) => reconcileSelectedZoneId(prev, analysis.zones, visibleStrategies));
  }, [analysis.zones, visibleStrategies]);

  const handleToggleStrategy = useCallback((type: StrategyType) => {
    setVisibleStrategies((prev) => toggleStrategyVisibility(prev, type));
  }, []);

  const handleShowAllStrategies = useCallback(() => {
    setVisibleStrategies(createStrategiesState(true));
  }, []);

  const handleHideAllStrategies = useCallback(() => {
    setVisibleStrategies(createStrategiesState(false));
  }, []);

  const handleToggleSoloStrategy = useCallback((type: StrategyType) => {
    setVisibleStrategies((prev) => toggleSoloStrategy(prev, type));
  }, []);

  const handleSelectSingleStrategy = useCallback((type: StrategyType) => {
    setVisibleStrategies(selectSingleStrategy(type));
  }, []);

  const handleToggleReplay = useCallback(() => {
    if (isReplay) {
      setIsReplay(false);
      setReplayPlaying(false);
      setViewport(defaultViewportFor(fullCandles.length, timeframe));
    } else {
      const startBar = Math.max(45, fullCandles.length - 36);
      setReplayCount(startBar);
      setReplayPlaying(false);
      setIsReplay(true);
      setViewport({
        rightOffsetIndex: startBar + 8,
        barSpacing: 11,
        manualPriceMin: null,
        manualPriceMax: null
      });
    }
  }, [isReplay, fullCandles.length, timeframe]);

  const handleResetView = useCallback(() => {
    setViewport(defaultViewportFor(activeCandles.length, timeframe));
  }, [activeCandles.length, timeframe]);

  const handleSelectZoneFromInspector = useCallback(
    (zone: StrategyZone | null) => {
      if (!zone) {
        setSelectedZoneId(null);
        return;
      }
      setSelectedZoneId(zone.id);
      setVisibleStrategies((prev) =>
        prev[zone.type] ? prev : { ...prev, [zone.type]: true }
      );
      const targetRight = Math.min(
        activeCandles.length + 10,
        Math.max(zone.endIndex + 16, zone.startIndex + 42)
      );
      setViewport((prev) => ({
        ...prev,
        rightOffsetIndex: targetRight,
        manualPriceMin: null,
        manualPriceMax: null
      }));
    },
    [activeCandles.length]
  );

  const handleZoom = useCallback((factor: number) => {
    setViewport((prev) => ({
      ...prev,
      barSpacing: Math.max(3.5, Math.min(34, prev.barSpacing * factor))
    }));
  }, []);

  const handleAddDrawing = useCallback((drawing: Omit<UserDrawing, 'id'>) => {
    setUserDrawings((prev) => [
      ...prev,
      { ...drawing, id: `draw-${Date.now()}-${Math.random().toString(36).slice(2, 6)}` }
    ]);
  }, []);

  const handleClearDrawings = useCallback(() => {
    setUserDrawings((prev) => prev.filter((d) => d.timeframe !== timeframe));
  }, [timeframe]);

  const lastCandle = activeCandles[activeCandles.length - 1];
  const prevCandle = activeCandles[activeCandles.length - 2] ?? lastCandle;
  const currentTfDrawingsCount = userDrawings.filter((d) => d.timeframe === timeframe).length;

  return (
    <div
      className="flex h-screen w-screen flex-col overflow-hidden bg-[#0B0E14] text-[#E6ECF5]"
      data-live-source={feedSource}
    >
      <TopToolbar
        timeframe={timeframe}
        onTimeframeChange={handleTimeframeChange}
        lastCandle={lastCandle}
        prevCandle={prevCandle}
        liveQuote={liveQuote}
        isRefreshing={isRefreshing}
        onRefresh={() => void fetchBootstrap(false)}
        trendBias={analysis.trendBias}
        visibleStrategies={visibleStrategies}
        onToggleStrategy={handleToggleStrategy}
        onIsolateStrategy={handleToggleSoloStrategy}
        onShowAllStrategies={handleShowAllStrategies}
        onHideAllStrategies={handleHideAllStrategies}
        strategyCounts={strategyCounts}
        showLabels={showLabels}
        onToggleLabels={() => setShowLabels((s) => !s)}
        isReplay={isReplay}
        onToggleReplay={handleToggleReplay}
        onResetView={handleResetView}
        inspectorOpen={inspectorOpen}
        onToggleInspector={() => setInspectorOpen((o) => !o)}
      />

      <main className="relative flex flex-1 min-h-0 w-full overflow-hidden">
        <DrawingRail
          activeTool={activeTool}
          onSelectTool={setActiveTool}
          onZoomIn={() => handleZoom(1.22)}
          onZoomOut={() => handleZoom(0.82)}
          drawingCount={currentTfDrawingsCount}
          onClearDrawings={handleClearDrawings}
        />

        <div className="relative flex flex-1 min-w-0 h-full overflow-hidden">
          {loading ? (
            <div className="flex flex-1 flex-col items-center justify-center gap-3 bg-[#0B0E14] text-xs text-[#94A3B8]">
              <RefreshCw className="h-5 w-5 animate-spin text-[#3B82F6]" />
              <span>Connecting to real-time XAUUSD spot feed…</span>
            </div>
          ) : feedError && activeCandles.length === 0 ? (
            <div className="flex flex-1 flex-col items-center justify-center gap-3 bg-[#0B0E14] px-6 text-center">
              <AlertTriangle className="h-6 w-6 text-[#F59E0B]" />
              <p className="text-sm font-semibold text-[#F1F5F9]">
                Live XAUUSD market feed unavailable
              </p>
              <p className="max-w-sm text-xs text-[#94A3B8]">{feedError}</p>
              <button
                type="button"
                onClick={() => void fetchBootstrap(true)}
                className="mt-1 rounded bg-[#2563EB] px-4 py-2 text-xs font-medium text-white hover:bg-[#1D4ED8] transition-colors cursor-pointer"
              >
                Retry Live Feed
              </button>
            </div>
          ) : (
            <TradingChartCanvas
              candles={activeCandles}
              timeframe={timeframe}
              viewport={viewport}
              onViewportChange={setViewport}
              zones={analysis.zones}
              visibleStrategies={visibleStrategies}
              selectedZoneId={selectedZoneId}
              onSelectZone={setSelectedZoneId}
              activeTool={activeTool}
              onToolReset={() => setActiveTool('crosshair')}
              userDrawings={userDrawings}
              onAddDrawing={handleAddDrawing}
              showLabels={showLabels}
            />
          )}

          {isReplay && activeCandles.length > 0 && (
            <ReplayBar
              currentIndex={activeCandles.length}
              totalBars={fullCandles.length}
              playing={replayPlaying}
              speed={replaySpeed}
              onTogglePlay={() => setReplayPlaying((p) => !p)}
              onStepBack={() => {
                setReplayPlaying(false);
                setReplayCount((c) => Math.max(40, c - 1));
              }}
              onStepForward={() => {
                setReplayPlaying(false);
                setReplayCount((c) => Math.min(fullCandles.length, c + 1));
              }}
              onToggleSpeed={() => setReplaySpeed((s) => (s === 1 ? 2 : 1))}
              onExit={handleToggleReplay}
            />
          )}
        </div>

        <StrategyInspector
          open={inspectorOpen}
          onClose={() => setInspectorOpen(false)}
          timeframe={timeframe}
          onTimeframeChange={handleTimeframeChange}
          mtfContext={mtfContext}
          zones={analysis.zones}
          visibleStrategies={visibleStrategies}
          strategyCounts={strategyCounts}
          onToggleStrategy={handleToggleStrategy}
          onIsolateStrategy={handleToggleSoloStrategy}
          onSelectSingleStrategy={handleSelectSingleStrategy}
          onShowAllStrategies={handleShowAllStrategies}
          onHideAllStrategies={handleHideAllStrategies}
          selectedZoneId={selectedZoneId}
          onSelectZone={handleSelectZoneFromInspector}
        />
      </main>
    </div>
  );
}
