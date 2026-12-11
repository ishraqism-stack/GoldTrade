export type Timeframe = 'M15' | 'H1' | 'H4' | 'D1' | 'W1';

export type StrategyType =
  | 'RTP'
  | 'LP'
  | 'GRBRK'
  | 'KINK'
  | 'HL_LEVEL'
  | 'TREND_NODE';

export type StrategySubType =
  | 'RTP_PIVOT'
  | 'FLOATING_NODE'
  | 'LP_SWEEP_HIGH'
  | 'LP_SWEEP_LOW'
  | 'GRBRK_MID'
  | 'GRBRK_RTP'
  | 'KINK_CONGESTION'
  | 'PDH'
  | 'PDL'
  | 'PWH'
  | 'PWL'
  | 'TREND_NODE';

export type ZoneStatus = 'active' | 'tested' | 'target_hit' | 'mitigated';

export interface Candle {
  time: number; // Unix timestamp in seconds
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
}

export interface LineSegment {
  startIndex: number;
  startPrice: number;
  endIndex: number;
  endPrice: number;
  label?: string;
  style?: 'solid' | 'dashed' | 'dotted';
}

export interface EventMarker {
  index: number;
  price: number;
  label: string;
  kind: 'sweep' | 'break' | 'pullback' | 'confirm' | 'impulse' | 'reject';
}

export interface StrategyZone {
  id: string;
  type: StrategyType;
  subType: StrategySubType;
  direction: 'bullish' | 'bearish';
  timeframe: Timeframe;
  startIndex: number;
  endIndex: number;
  extendRight: boolean;
  priceHigh: number;
  priceLow: number;
  midPrice: number;
  label: string;
  shortLabel: string;
  status: ZoneStatus;
  approach: string;
  entryPrice: number;
  stopLoss: number;
  target1: number;
  target2: number;
  riskReward: number;
  rationale: string;
  checklist: string[];
  /** Optional structural ray/trendline associated with this zone */
  referenceLine?: LineSegment;
  /** Optional secondary node line (e.g., Floating Node 50% or LP 50% close node) */
  midNodePrice?: number;
  midNodeLabel?: string;
  /** Event markers (sweep wick, break bar, confirmation close, live pullback) */
  markers?: EventMarker[];
}

export interface KeyLevel {
  id: 'PWH' | 'PWL' | 'PDH' | 'PDL';
  label: string;
  price: number;
  originIndex: number;
  scope: 'weekly' | 'daily';
  reaction: 'Pending' | 'Rejection' | 'Breakout + Retest' | 'Sweep';
  direction: 'bullish' | 'bearish';
}

export interface TimeframeBias {
  timeframe: Timeframe;
  bias: 'Bullish' | 'Bearish' | 'Pullback';
  structureNote: string;
  activeCount: number;
}

export interface StrategyAnalysis {
  timeframe: Timeframe;
  zones: StrategyZone[];
  keyLevels: KeyLevel[];
  trendBias: 'Bullish' | 'Bearish' | 'Pullback';
  summary: string;
}

export type DrawingTool = 'crosshair' | 'measure' | 'trendline' | 'zone';

export interface UserDrawing {
  id: string;
  tool: 'trendline' | 'zone';
  timeframe: Timeframe;
  startIndex: number;
  startPrice: number;
  endIndex: number;
  endPrice: number;
  label: string;
}

export interface ChartViewport {
  /** Index of the rightmost visible bar (can exceed candles.length - 1 for right margin) */
  rightOffsetIndex: number;
  /** Pixels per candlestick slot */
  barSpacing: number;
  /** Optional manual price bounds (null = auto-fit visible candles) */
  manualPriceMin: number | null;
  manualPriceMax: number | null;
}

export const STRATEGY_META: Record<
  StrategyType,
  {
    name: string;
    shortName: string;
    color: string;
    fillRgba: string;
    borderRgba: string;
    textHex: string;
    bookSummary: string;
    rules: string[];
  }
> = {
  RTP: {
    name: 'Return to Pivot',
    shortName: 'RTP',
    color: '#3B82F6',
    fillRgba: 'rgba(59, 130, 246, 0.14)',
    borderRgba: 'rgba(59, 130, 246, 0.78)',
    textHex: '#93C5FD',
    bookSummary:
      'Price returning to the inner area of a structural pivot where buyers or sellers made their last push before launching a new leg.',
    rules: [
      'Forms inside the pivot bar (whole pivot bar) or just beside it.',
      'High-probability arrivals: CP (Compression Price), quick Spike, or Settlement Pivot (double drive).',
      'Confirm entries with a key bar / pin bar and verify the zone delivered a live pullback.',
      'Track Floating Nodes (FN) at the 50% midpoint of impulse long bars for fractal continuations.'
    ]
  },
  LP: {
    name: 'Liquidity Pool',
    shortName: 'LP',
    color: '#F59E0B',
    fillRgba: 'rgba(245, 158, 11, 0.14)',
    borderRgba: 'rgba(245, 158, 11, 0.80)',
    textHex: '#FCD34D',
    bookSummary:
      'Stop-hunt and liquidity collection behind clean major highs or lows on Weekly, Daily, H4, or H1 levels.',
    rules: [
      'Prioritise clean, obvious swing highs and lows holding resting stop-loss orders.',
      'Wait for penetration (hunt) followed by a full-bodied confirmation close back inside.',
      'Do not enter directly on the sweep — enter on the pullback to the 50% candle-close node or its RTP.',
      'Fractal rules apply across timeframes (FL, Long Shadow, or Long Bar redefinitions).'
    ]
  },
  GRBRK: {
    name: 'Breakout Decision Node',
    shortName: 'GRBRK',
    color: '#14B8A6',
    fillRgba: 'rgba(20, 184, 166, 0.14)',
    borderRgba: 'rgba(20, 184, 166, 0.78)',
    textHex: '#5EEAD4',
    bookSummary:
      'Identifies the originating decision node inside the leg that broke a major structural, daily, or weekly level.',
    rules: [
      'Trace back the breakout leg to locate the Mid-Leg Node (order accumulation midpoint) and the leg RTP.',
      'Price often gives a live pullback to the Mid-Leg Node first, then travels to activate the RTP.',
      'When the leg RTP sits close to the broken level, the RTP acts as the primary decision node.',
      'Align lower-timeframe pullback entries with higher-timeframe structural context.'
    ]
  },
  KINK: {
    name: 'Kink Candle',
    shortName: 'KINK',
    color: '#A855F7',
    fillRgba: 'rgba(168, 85, 247, 0.15)',
    borderRgba: 'rgba(168, 85, 247, 0.78)',
    textHex: '#D8B4FE',
    bookSummary:
      'A 1–2 candle micro-structural pause with compact bodies where directional energy stores before an impulse leg.',
    rules: [
      'Must sit inside a Structural Key Zone (supply, demand, or RTP area).',
      'Must be followed immediately by a clear Impulse Leg (Rally or Drop) breaking prior momentum.',
      'Drop one timeframe (e.g., D1 to H4, or H4 to H1) to refine the exact congestion zone.',
      'Acts as a fractal Trigger Point for Mid-Range Nodes and RTP reactions.'
    ]
  },
  HL_LEVEL: {
    name: 'PWH / PWL / PDH / PDL',
    shortName: 'PDH/PWH',
    color: '#CBD5E1',
    fillRgba: 'rgba(203, 213, 225, 0.08)',
    borderRgba: 'rgba(203, 213, 225, 0.65)',
    textHex: '#E2E8F0',
    bookSummary:
      'Previous Day and Previous Week highs and lows where pending orders cluster for reversals or breakout-retests.',
    rules: [
      'Day trading: track PDH / PDL on H4, H1, and M15. Swing trading: track PWH / PWL on H4 and D1.',
      'Scenario 1 (Rejection): failed break + full-bodied close in opposite direction (Short PDH / Long PDL).',
      'Scenario 2 (Breakout + Retest): strong breakout candle + live pullback retest (often aligns with GRBRK 1H).'
    ]
  },
  TREND_NODE: {
    name: 'Trend Node',
    shortName: 'Trend',
    color: '#F97316',
    fillRgba: 'rgba(249, 115, 22, 0.14)',
    borderRgba: 'rgba(249, 115, 22, 0.80)',
    textHex: '#FDBA74',
    bookSummary:
      'The decision node (last compression or order accumulation) responsible for breaking a validated trendline.',
    rules: [
      'Draw a valid multi-touch structural trendline on H4, D1, or 1H.',
      'Mark the Trend Node Zone — the last compression base right before the dynamic line breaks.',
      'After a clean break, enter in the breakout direction when price returns to the Trend Node Zone.'
    ]
  }
};
