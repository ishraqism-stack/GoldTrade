import type { Candle, Timeframe } from './types.ts';

export interface LiveSpotQuote {
  symbol: 'XAUUSD';
  bid: number;
  ask: number;
  mid: number;
  spread: number;
  timestamp: number; // ms
  source: string;
}

export interface LiveMarketBootstrap {
  symbol: 'XAUUSD';
  quote: LiveSpotQuote;
  basisOffset: number;
  candlesByTf: Record<Timeframe, Candle[]>;
  candleSource: string;
  fetchedAt: number;
}

function round2(v: number): number {
  return Math.round(v * 100) / 100;
}

/**
 * Parses Swissquote public BBO quote JSON for XAU/USD into a validated LiveSpotQuote.
 */
export function parseSwissquoteXauUsd(payload: unknown): LiveSpotQuote | null {
  if (!Array.isArray(payload) || payload.length === 0) return null;

  for (const entry of payload) {
    if (!entry || typeof entry !== 'object') continue;
    const rec = entry as Record<string, unknown>;
    const profiles = rec.spreadProfilePrices;
    if (!Array.isArray(profiles) || profiles.length === 0) continue;

    // Prefer standard/premium/prime profile with tightest valid spread
    let bestBid = NaN;
    let bestAsk = NaN;
    let bestSpread = Infinity;

    for (const p of profiles) {
      if (!p || typeof p !== 'object') continue;
      const pr = p as Record<string, unknown>;
      const bid = Number(pr.bid);
      const ask = Number(pr.ask);
      if (Number.isFinite(bid) && Number.isFinite(ask) && bid > 500 && ask >= bid) {
        const sp = ask - bid;
        if (sp < bestSpread) {
          bestSpread = sp;
          bestBid = bid;
          bestAsk = ask;
        }
      }
    }

    if (Number.isFinite(bestBid) && Number.isFinite(bestAsk)) {
      const ts = Number(rec.ts);
      const mid = round2((bestBid + bestAsk) / 2);
      return {
        symbol: 'XAUUSD',
        bid: round2(bestBid),
        ask: round2(bestAsk),
        mid,
        spread: round2(bestAsk - bestBid),
        timestamp: Number.isFinite(ts) && ts > 0 ? ts : Date.now(),
        source: 'Swissquote Interbank Spot'
      };
    }
  }

  return null;
}

/**
 * Parses Yahoo Finance v8 chart JSON into clean, chronologically sorted OHLCV candles.
 */
export function parseYahooChartCandles(payload: unknown): Candle[] {
  if (!payload || typeof payload !== 'object') return [];
  const root = payload as Record<string, unknown>;
  const chart = root.chart as Record<string, unknown> | undefined;
  const results = chart?.result;
  if (!Array.isArray(results) || results.length === 0) return [];

  const first = results[0] as Record<string, unknown>;
  const timestamps = first.timestamp;
  const indicators = first.indicators as Record<string, unknown> | undefined;
  const quotes = indicators?.quote;
  if (!Array.isArray(timestamps) || !Array.isArray(quotes) || quotes.length === 0) return [];

  const q = quotes[0] as Record<string, unknown>;
  const opens = Array.isArray(q.open) ? q.open : [];
  const highs = Array.isArray(q.high) ? q.high : [];
  const lows = Array.isArray(q.low) ? q.low : [];
  const closes = Array.isArray(q.close) ? q.close : [];
  const volumes = Array.isArray(q.volume) ? q.volume : [];

  const out: Candle[] = [];
  for (let i = 0; i < timestamps.length; i++) {
    const time = Number(timestamps[i]);
    const open = Number(opens[i]);
    const high = Number(highs[i]);
    const low = Number(lows[i]);
    const close = Number(closes[i]);
    const rawVol = Number(volumes[i]);

    if (
      !Number.isFinite(time) ||
      !Number.isFinite(open) ||
      !Number.isFinite(high) ||
      !Number.isFinite(low) ||
      !Number.isFinite(close) ||
      open <= 0 ||
      close <= 0
    ) {
      continue;
    }

    const safeHigh = Math.max(high, open, close);
    const safeLow = Math.min(low, open, close);
    const volume = Number.isFinite(rawVol) && rawVol > 0 ? Math.round(rawVol) : 120;

    // Deduplicate identical timestamps by keeping the latest bar
    if (out.length > 0 && out[out.length - 1].time === time) {
      out[out.length - 1] = {
        time,
        open: round2(open),
        high: round2(safeHigh),
        low: round2(safeLow),
        close: round2(close),
        volume
      };
    } else {
      out.push({
        time,
        open: round2(open),
        high: round2(safeHigh),
        low: round2(safeLow),
        close: round2(close),
        volume
      });
    }
  }

  return out.sort((a, b) => a.time - b.time);
}

/**
 * Parses Binance klines array (PAXGUSDT fallback if COMEX feed is temporarily unavailable).
 */
export function parseBinanceKlines(payload: unknown): Candle[] {
  if (!Array.isArray(payload)) return [];
  const out: Candle[] = [];

  for (const row of payload) {
    if (!Array.isArray(row) || row.length < 6) continue;
    const openTimeMs = Number(row[0]);
    const open = Number(row[1]);
    const high = Number(row[2]);
    const low = Number(row[3]);
    const close = Number(row[4]);
    const vol = Number(row[5]);

    if (
      !Number.isFinite(openTimeMs) ||
      !Number.isFinite(open) ||
      !Number.isFinite(high) ||
      !Number.isFinite(low) ||
      !Number.isFinite(close)
    ) {
      continue;
    }

    out.push({
      time: Math.floor(openTimeMs / 1000),
      open: round2(open),
      high: round2(Math.max(high, open, close)),
      low: round2(Math.min(low, open, close)),
      close: round2(close),
      volume: Math.max(1, Math.round((Number.isFinite(vol) ? vol : 1) * 100))
    });
  }

  return out.sort((a, b) => a.time - b.time);
}

/**
 * Shifts COMEX Gold Futures (GC=F) OHLCV candles by the real-time futures-to-spot basis
 * so every candle matches live Spot XAU/USD pricing while preserving exact OHLCV structure.
 */
export function applySpotBasisOffset(candles: Candle[], basisOffset: number): Candle[] {
  if (!Number.isFinite(basisOffset) || Math.abs(basisOffset) < 0.005) {
    return candles;
  }
  return candles.map((c) => ({
    ...c,
    open: round2(c.open - basisOffset),
    high: round2(c.high - basisOffset),
    low: round2(c.low - basisOffset),
    close: round2(c.close - basisOffset)
  }));
}

/**
 * Applies a live streaming spot tick to the active rightmost candle (or rolls a new candle
 * if the timeframe bucket has advanced), keeping real-time price & wicks accurate.
 */
export function applyLiveTickToCandles(
  candles: Candle[],
  price: number,
  timestampSec: number,
  timeframe: Timeframe
): Candle[] {
  if (candles.length === 0 || !Number.isFinite(price) || price <= 0) return candles;

  const bucketSeconds: Record<Timeframe, number> = {
    M15: 900,
    H1: 3600,
    H4: 14400,
    D1: 86400,
    W1: 604800
  };
  const step = bucketSeconds[timeframe];
  const last = candles[candles.length - 1];
  const roundedPrice = round2(price);

  // If current tick belongs to a newer bucket (and is not wildly skewed), roll a new bar
  const currentBucket = Math.floor(timestampSec / step) * step;
  if (timeframe !== 'W1' && timeframe !== 'D1' && currentBucket >= last.time + step) {
    return [
      ...candles,
      {
        time: currentBucket,
        open: last.close,
        high: Math.max(last.close, roundedPrice),
        low: Math.min(last.close, roundedPrice),
        close: roundedPrice,
        volume: 25
      }
    ];
  }

  // Update the live active candle's close, high, and low
  const updatedLast: Candle = {
    ...last,
    high: Math.max(last.high, roundedPrice),
    low: Math.min(last.low, roundedPrice),
    close: roundedPrice
  };

  const next = candles.slice();
  next[next.length - 1] = updatedLast;
  return next;
}

/**
 * Aggregates live 1H candles into institutional 4H candles cleanly.
 */
export function buildLiveH4FromH1(h1Candles: Candle[]): Candle[] {
  if (h1Candles.length === 0) return [];
  const buckets = new Map<number, Candle>();
  const step = 14400;

  for (const c of h1Candles) {
    const key = Math.floor(c.time / step) * step;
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
