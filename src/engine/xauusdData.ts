import type { Candle, Timeframe } from './types';

/**
 * Deterministic PRNG (Mulberry32) so XAUUSD data is reproducible across reloads and unit tests.
 */
function createRng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function round2(val: number): number {
  return Math.round(val * 100) / 100;
}

interface AnchorPoint {
  bar: number;
  price: number;
  regime: 'trend' | 'cp' | 'kink' | 'sweep' | 'impulse' | 'base';
}

/**
 * Generates a realistic, structurally coherent M15 XAUUSD (Gold Spot) dataset (~22 trading days, 2112 bars)
 * and aggregates it upward into H1, H4, D1, and W1, prepending clean historical D1/W1/H4 structure so
 * every timeframe has rich history while maintaining 100% mathematical consistency across the live window.
 */
function buildMasterM15Candles(): Candle[] {
  const rng = createRng(20261210);
  // 22 trading days * 96 M15 bars/day = 2112 M15 bars
  // Start: Monday 2026-11-11 00:00 UTC -> ends ~2026-12-10
  const totalBars = 2112;
  const startTs = Math.floor(Date.UTC(2026, 10, 10, 0, 0, 0) / 1000);

  // Carefully sculpted realistic Gold (XAUUSD) price-action waypoints containing genuine:
  // - Higher-timeframe bullish macro leg & pullbacks
  // - Clean swing highs/lows that get liquidity-swept (LP) with full-body confirmation closes
  // - Compression Price (CP) ramps into Return to Pivot (RTP) zones
  // - 1–2 bar Kink Candles followed by sharp impulse rallies/drops
  // - Structural breakouts (GRBRK) with Mid-Leg accumulation nodes & RTP returns
  // - Multi-touch trendlines broken decisively with Trend Node retests
  const anchors: AnchorPoint[] = [
    // Week 1 (bars 0..479): Macro bullish base & first breakout
    { bar: 0, price: 2612.0, regime: 'base' },
    { bar: 70, price: 2628.5, regime: 'trend' },
    { bar: 120, price: 2618.2, regime: 'cp' },
    { bar: 145, price: 2619.0, regime: 'kink' },
    { bar: 195, price: 2648.4, regime: 'impulse' },
    { bar: 260, price: 2634.0, regime: 'cp' },
    { bar: 315, price: 2656.8, regime: 'trend' },
    { bar: 375, price: 2641.5, regime: 'cp' },
    { bar: 430, price: 2668.0, regime: 'impulse' },
    { bar: 479, price: 2658.4, regime: 'base' },

    // Week 2 (bars 480..959): Expansion into high, trendline touches, then liquidity sweep & drop
    { bar: 540, price: 2679.2, regime: 'trend' },
    { bar: 600, price: 2664.0, regime: 'cp' },
    { bar: 660, price: 2692.5, regime: 'impulse' },
    { bar: 720, price: 2678.0, regime: 'cp' },
    { bar: 785, price: 2708.4, regime: 'trend' },
    { bar: 830, price: 2697.0, regime: 'kink' },
    { bar: 875, price: 2714.6, regime: 'sweep' }, // Sweeps high then rejects
    { bar: 920, price: 2682.5, regime: 'impulse' },
    { bar: 959, price: 2689.0, regime: 'cp' },

    // Week 3 (bars 960..1439): Previous Week (PWH ~2742.80, PWL ~2652.40) — rich structural leg
    { bar: 1015, price: 2666.0, regime: 'trend' },
    { bar: 1055, price: 2652.4, regime: 'sweep' }, // PWL anchor & LP low sweep
    { bar: 1110, price: 2684.0, regime: 'impulse' }, // Strong confirmation & Mid-Leg
    { bar: 1155, price: 2673.5, regime: 'cp' }, // Pullback to Mid-Leg / RTP
    { bar: 1175, price: 2675.2, regime: 'kink' }, // Kink pause before rally
    { bar: 1245, price: 2718.0, regime: 'impulse' }, // GRBRK breaking 2708.40
    { bar: 1295, price: 2703.2, regime: 'cp' }, // Retest of Mid-Leg GRBRK
    { bar: 1355, price: 2742.8, regime: 'impulse' }, // PWH peak
    { bar: 1395, price: 2722.0, regime: 'trend' },
    { bar: 1439, price: 2728.5, regime: 'base' },

    // Week 4 (bars 1440..2111): Current week with crystal-clear PDH/PDL, Trendline break, Kink, RTP, LP, GRBRK
    // Day -4 (1440..1535): Descending trendline touch 1
    { bar: 1480, price: 2736.4, regime: 'trend' },
    { bar: 1535, price: 2709.0, regime: 'trend' },
    // Day -3 (1536..1631): Descending trendline touch 2 & Compression into RTP
    { bar: 1580, price: 2727.8, regime: 'cp' },
    { bar: 1631, price: 2698.4, regime: 'impulse' },
    // Day -2 (1632..1727): Trendline touch 3 + LP Low Sweep + Full-body reversal
    { bar: 1672, price: 2718.6, regime: 'cp' },
    { bar: 1705, price: 2693.2, regime: 'sweep' }, // Liquidity sweep below 2698.40!
    { bar: 1727, price: 2708.8, regime: 'impulse' },
    // Previous Day (Day -1, bars 1728..1823): PDH ~2734.60, PDL ~2701.20 — Clean Kink + Trendline Break + GRBRK
    { bar: 1752, price: 2701.2, regime: 'cp' }, // PDL + pullback to LP 50% close node
    { bar: 1768, price: 2704.0, regime: 'kink' }, // Kink Candle pause inside demand!
    { bar: 1806, price: 2734.6, regime: 'impulse' }, // Breaks descending trendline & prior high (GRBRK + PDH)
    { bar: 1823, price: 2724.5, regime: 'cp' },
    // Today (Day 0, bars 1824..2111): Live pullback into GRBRK / Trend Node, sweep of PDH, pullback & continuation
    { bar: 1864, price: 2714.8, regime: 'cp' }, // Live pullback into Trend Node / GRBRK Mid-Leg
    { bar: 1882, price: 2716.2, regime: 'kink' }, // H1/M15 Kink Candle
    { bar: 1938, price: 2746.5, regime: 'impulse' }, // Breaks PDH & sweeps PWH (2742.80)!
    { bar: 1966, price: 2726.4, regime: 'impulse' }, // Full-bodied close back inside PWH (LP High confirmation)
    { bar: 1998, price: 2738.2, regime: 'cp' }, // Pullback to LP 50% close-candle node / RTP
    { bar: 2044, price: 2708.5, regime: 'impulse' }, // Heavy drop hitting Reward 1 & testing GRBRK RTP
    { bar: 2076, price: 2723.8, regime: 'cp' }, // Compression bounce off demand RTP
    { bar: 2111, price: 2719.4, regime: 'trend' }
  ];

  // Interpolate anchor curve
  const candles: Candle[] = [];
  let prevClose = anchors[0].price;

  for (let i = 0; i < totalBars; i++) {
    // Advance timestamp skipping weekends (Sat/Sun) cleanly in 15m steps
    const dayIdx = Math.floor(i / 96);
    const barInDay = i % 96;
    const weekIdx = Math.floor(dayIdx / 5);
    const dayOfWeek = dayIdx % 5; // 0=Mon..4=Fri
    const calendarDays = weekIdx * 7 + dayOfWeek;
    const time = startTs + calendarDays * 86400 + barInDay * 900;

    // Locate segment
    let segIdx = 0;
    for (let s = 0; s < anchors.length - 1; s++) {
      if (i >= anchors[s].bar && i <= anchors[s + 1].bar) {
        segIdx = s;
        break;
      }
    }
    const a0 = anchors[segIdx];
    const a1 = anchors[Math.min(segIdx + 1, anchors.length - 1)];
    const span = Math.max(1, a1.bar - a0.bar);
    const t = (i - a0.bar) / span;

    // Smoothstep for organic flow, linear for impulses
    const eased =
      a1.regime === 'impulse'
        ? t
        : a1.regime === 'cp'
          ? t + Math.sin(t * Math.PI * 3) * 0.04
          : t * t * (3 - 2 * t);

    const targetPrice = a0.price + (a1.price - a0.price) * eased;

    // Volatility profile by regime and trading session (London/NY sessions higher vol)
    const hourUtc = Math.floor(barInDay / 4);
    const sessionMult =
      (hourUtc >= 7 && hourUtc <= 11) || (hourUtc >= 13 && hourUtc <= 17)
        ? 1.35
        : hourUtc >= 0 && hourUtc <= 5
          ? 0.65
          : 0.95;

    let noiseScale = 1.6 * sessionMult;
    if (a1.regime === 'kink') noiseScale = 0.48;
    else if (a1.regime === 'cp') noiseScale = 0.92 * sessionMult;
    else if (a1.regime === 'impulse') noiseScale = 2.05 * sessionMult;
    else if (a1.regime === 'sweep') noiseScale = 1.85 * sessionMult;

    const open = prevClose;
    const jitter = (rng() - 0.5) * noiseScale * 1.4;
    let close = targetPrice + jitter;

    // Ensure kink regime keeps compact bodies
    if (a1.regime === 'kink') {
      close = open + (targetPrice - open) * 0.35 + (rng() - 0.5) * 0.55;
    }

    // Generate authentic Gold wicks
    const body = Math.abs(close - open);
    let upperWick = (0.3 + rng() * 1.1) * (noiseScale * 0.55);
    let lowerWick = (0.3 + rng() * 1.1) * (noiseScale * 0.55);

    // Pin/sweep wick accent at exact sweep anchors
    if (a1.regime === 'sweep' && Math.abs(i - a1.bar) <= 1) {
      if (a1.price > a0.price) {
        upperWick += 4.2 + rng() * 2.1;
        close -= 2.2;
      } else {
        lowerWick += 4.2 + rng() * 2.1;
        close += 2.2;
      }
    }

    const high = Math.max(open, close) + upperWick;
    const low = Math.min(open, close) - lowerWick;

    // Authentic volume profile correlating with body displacement & session
    const baseVol = 420 * sessionMult;
    const impulseBoost = a1.regime === 'impulse' ? 1.8 : a1.regime === 'kink' ? 0.55 : 1.0;
    const volume = Math.round(baseVol * impulseBoost * (0.7 + rng() * 0.7) + body * 85);

    candles.push({
      time,
      open: round2(open),
      high: round2(high),
      low: round2(low),
      close: round2(close),
      volume
    });

    prevClose = round2(close);
  }

  return candles;
}

/**
 * Aggregates lower-timeframe candles into a higher timeframe bucket.
 */
export function aggregateCandles(
  source: Candle[],
  bucketSeconds: number,
  alignToWeek = false
): Candle[] {
  if (source.length === 0) return [];
  const buckets = new Map<number, Candle>();

  for (const c of source) {
    let key: number;
    if (alignToWeek) {
      const d = new Date(c.time * 1000);
      const day = d.getUTCDay(); // 0=Sun..6=Sat
      const diffToMon = (day + 6) % 7;
      const mon = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() - diffToMon) / 1000;
      key = Math.floor(mon);
    } else {
      key = Math.floor(c.time / bucketSeconds) * bucketSeconds;
    }

    const existing = buckets.get(key);
    if (!existing) {
      buckets.set(key, {
        time: key,
        open: c.open,
        high: c.high,
        low: c.low,
        close: c.close,
        volume: c.volume
      });
    } else {
      existing.high = Math.max(existing.high, c.high);
      existing.low = Math.min(existing.low, c.low);
      existing.close = c.close;
      existing.volume += c.volume;
    }
  }

  return Array.from(buckets.values()).sort((a, b) => a.time - b.time);
}

/**
 * Prepends realistic historical candles before the live aggregated window so H4, D1, and W1
 * views look full-bodied like a real trading terminal (e.g., 140+ bars on H4, 120+ on D1, 56+ on W1).
 */
function prependHistory(
  liveCandles: Candle[],
  count: number,
  stepSeconds: number,
  seed: number,
  driftPerBar: number,
  volScale: number
): Candle[] {
  if (liveCandles.length === 0 || count <= 0) return liveCandles;
  const rng = createRng(seed);
  const firstLive = liveCandles[0];

  // Build backward from firstLive.open, then reverse
  const histReversed: Candle[] = [];
  let nextOpen = firstLive.open;

  for (let i = 1; i <= count; i++) {
    // Structural wave + pullback rhythm
    const wave = Math.sin(i * 0.24) * volScale * 0.85 + Math.cos(i * 0.09) * volScale * 0.5;
    const step = driftPerBar + wave * 0.25 + (rng() - 0.5) * volScale;
    const close = nextOpen;
    const open = close - step;
    const wickUp = (0.25 + rng() * 0.85) * volScale * 0.55;
    const wickDown = (0.25 + rng() * 0.85) * volScale * 0.55;
    const high = Math.max(open, close) + wickUp;
    const low = Math.min(open, close) - wickDown;

    // Skip weekend days for intraday/daily
    const time = firstLive.time - i * stepSeconds;
    const volume = Math.round((800 + rng() * 1400) * (volScale / 6) * 2.5);

    histReversed.push({
      time,
      open: round2(open),
      high: round2(high),
      low: round2(low),
      close: round2(close),
      volume
    });

    nextOpen = round2(open);
  }

  return [...histReversed.reverse(), ...liveCandles];
}

export interface MultiTimeframeDataset {
  symbol: 'XAUUSD';
  name: string;
  candlesByTf: Record<Timeframe, Candle[]>;
}

let cachedDataset: MultiTimeframeDataset | null = null;

export function getXauUsdDataset(): MultiTimeframeDataset {
  if (cachedDataset) return cachedDataset;

  const m15Full = buildMasterM15Candles();
  const h1Live = aggregateCandles(m15Full, 3600);
  const h4Live = aggregateCandles(m15Full, 14400);
  const d1Live = aggregateCandles(m15Full, 86400);
  const w1Live = aggregateCandles(m15Full, 604800, true);

  // Keep last 420 M15 bars (~4.5 trading days) for crisp M15 view;
  // full H1 (~528 bars), plus rich historical context for H4, D1, W1
  const m15 = m15Full.slice(-420);
  const h1 = h1Live.slice(-360);
  const h4 = prependHistory(h4Live, 90, 14400, 9104, 0.72, 10.5);
  const d1 = prependHistory(d1Live, 110, 86400, 9105, 1.95, 22.0);
  const w1 = prependHistory(w1Live, 58, 604800, 9106, 6.2, 46.0);

  cachedDataset = {
    symbol: 'XAUUSD',
    name: 'Gold Spot / US Dollar',
    candlesByTf: {
      M15: m15,
      H1: h1,
      H4: h4,
      D1: d1,
      W1: w1
    }
  };

  return cachedDataset;
}
