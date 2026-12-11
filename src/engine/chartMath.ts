import type { Candle, ChartViewport, StrategyZone, Timeframe } from './types';

export interface ChartLayout {
  width: number;
  height: number;
  plotLeft: number;
  plotTop: number;
  plotWidth: number;
  plotHeight: number;
  priceAxisWidth: number;
  timeAxisHeight: number;
}

export function computeChartLayout(width: number, height: number): ChartLayout {
  const priceAxisWidth = width < 520 ? 64 : 76;
  const timeAxisHeight = 28;
  const plotLeft = 0;
  const plotTop = 0;
  const plotWidth = Math.max(120, width - priceAxisWidth);
  const plotHeight = Math.max(120, height - timeAxisHeight);
  return {
    width,
    height,
    plotLeft,
    plotTop,
    plotWidth,
    plotHeight,
    priceAxisWidth,
    timeAxisHeight
  };
}

export function indexToX(
  index: number,
  viewport: ChartViewport,
  layout: ChartLayout
): number {
  const distFromRight = viewport.rightOffsetIndex - index;
  return layout.plotLeft + layout.plotWidth - distFromRight * viewport.barSpacing - viewport.barSpacing * 0.5;
}

export function xToIndex(
  x: number,
  viewport: ChartViewport,
  layout: ChartLayout
): number {
  const pxFromRight = layout.plotLeft + layout.plotWidth - x - viewport.barSpacing * 0.5;
  return viewport.rightOffsetIndex - pxFromRight / viewport.barSpacing;
}

export function priceToY(
  price: number,
  priceMin: number,
  priceMax: number,
  layout: ChartLayout
): number {
  const span = Math.max(0.0001, priceMax - priceMin);
  const norm = (priceMax - price) / span;
  return layout.plotTop + norm * layout.plotHeight;
}

export function yToPrice(
  y: number,
  priceMin: number,
  priceMax: number,
  layout: ChartLayout
): number {
  const norm = (y - layout.plotTop) / Math.max(1, layout.plotHeight);
  return priceMax - norm * (priceMax - priceMin);
}

export function getVisibleIndexRange(
  totalCandles: number,
  viewport: ChartViewport,
  layout: ChartLayout
): { startIdx: number; endIdx: number } {
  const visibleBars = Math.ceil(layout.plotWidth / Math.max(2, viewport.barSpacing)) + 4;
  const endIdx = Math.min(totalCandles - 1, Math.ceil(viewport.rightOffsetIndex) + 2);
  const startIdx = Math.max(0, Math.floor(viewport.rightOffsetIndex - visibleBars));
  return { startIdx, endIdx };
}

export function computeVisiblePriceRange(
  candles: Candle[],
  viewport: ChartViewport,
  layout: ChartLayout,
  extraPrices: number[] = []
): { min: number; max: number } {
  if (viewport.manualPriceMin !== null && viewport.manualPriceMax !== null) {
    return { min: viewport.manualPriceMin, max: viewport.manualPriceMax };
  }
  if (candles.length === 0) return { min: 2600, max: 2750 };

  const { startIdx, endIdx } = getVisibleIndexRange(candles.length, viewport, layout);
  let low = Infinity;
  let high = -Infinity;

  for (let i = startIdx; i <= endIdx; i++) {
    const c = candles[i];
    if (!c) continue;
    if (c.low < low) low = c.low;
    if (c.high > high) high = c.high;
  }

  if (!Number.isFinite(low) || !Number.isFinite(high)) {
    const last = candles[candles.length - 1];
    low = last.low - 10;
    high = last.high + 10;
  }

  // Include nearby key levels so PDH/PDL/PWH/PWL don't sit right off edge if close
  const baseSpan = Math.max(2, high - low);
  for (const p of extraPrices) {
    if (p >= low - baseSpan * 0.25 && p <= high + baseSpan * 0.25) {
      if (p < low) low = p;
      if (p > high) high = p;
    }
  }

  const finalSpan = Math.max(2, high - low);
  const padTop = finalSpan * 0.14;
  const padBottom = finalSpan * 0.18; // Extra room at bottom for subtle volume histogram
  return {
    min: low - padBottom,
    max: high + padTop
  };
}

/**
 * Generates clean human-friendly price grid ticks for XAUUSD (e.g., $2, $5, $10, $20, $50).
 */
export function computePriceTicks(min: number, max: number, targetCount = 8): number[] {
  const span = Math.max(0.1, max - min);
  const rawStep = span / Math.max(2, targetCount);
  const niceSteps = [0.25, 0.5, 1, 2, 2.5, 5, 10, 20, 25, 50, 100, 200];
  let step = niceSteps[niceSteps.length - 1];
  for (const s of niceSteps) {
    if (s >= rawStep) {
      step = s;
      break;
    }
  }

  const first = Math.ceil(min / step) * step;
  const ticks: number[] = [];
  for (let v = first; v <= max; v += step) {
    ticks.push(Math.round(v * 100) / 100);
  }
  return ticks;
}

export function formatTimeAxisLabel(timestampSec: number, timeframe: Timeframe): string {
  const d = new Date(timestampSec * 1000);
  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const mon = months[d.getUTCMonth()];
  const day = String(d.getUTCDate()).padStart(2, '0');
  const hh = String(d.getUTCHours()).padStart(2, '0');
  const mm = String(d.getUTCMinutes()).padStart(2, '0');

  if (timeframe === 'W1' || timeframe === 'D1') {
    return `${mon} ${day}`;
  }
  if (d.getUTCHours() === 0 && d.getUTCMinutes() === 0) {
    return `${mon} ${day}`;
  }
  return `${day} ${hh}:${mm}`;
}

export function formatCrosshairTime(timestampSec: number, timeframe: Timeframe): string {
  const d = new Date(timestampSec * 1000);
  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const mon = months[d.getUTCMonth()];
  const day = String(d.getUTCDate()).padStart(2, '0');
  const yr = String(d.getUTCFullYear()).slice(-2);
  const hh = String(d.getUTCHours()).padStart(2, '0');
  const mm = String(d.getUTCMinutes()).padStart(2, '0');
  if (timeframe === 'D1' || timeframe === 'W1') {
    return `${day} ${mon} '${yr}`;
  }
  return `${day} ${mon} ${hh}:${mm}`;
}

export function hitTestZone(
  x: number,
  y: number,
  zones: StrategyZone[],
  totalCandles: number,
  viewport: ChartViewport,
  layout: ChartLayout,
  priceMin: number,
  priceMax: number
): StrategyZone | null {
  // Check non-HL_LEVEL boxes first (more specific), then horizontal key levels
  const ordered = [
    ...zones.filter((z) => z.type !== 'HL_LEVEL').reverse(),
    ...zones.filter((z) => z.type === 'HL_LEVEL')
  ];

  for (const z of ordered) {
    const x1 = indexToX(z.startIndex, viewport, layout);
    const x2 = z.extendRight
      ? layout.plotLeft + layout.plotWidth
      : indexToX(Math.min(totalCandles - 1, z.endIndex), viewport, layout);
    const yTop = priceToY(z.priceHigh, priceMin, priceMax, layout);
    const yBot = priceToY(z.priceLow, priceMin, priceMax, layout);

    const padY = z.type === 'HL_LEVEL' ? 6 : 3;
    const minX = Math.min(x1, x2) - 4;
    const maxX = Math.max(x1, x2) + 4;

    if (x >= minX && x <= maxX && y >= yTop - padY && y <= yBot + padY) {
      return z;
    }
  }
  return null;
}

export function calculateMeasureStats(
  startIndex: number,
  startPrice: number,
  endIndex: number,
  endPrice: number
): {
  priceDelta: number;
  percentDelta: number;
  pips: number;
  bars: number;
} {
  const priceDelta = Math.round((endPrice - startPrice) * 100) / 100;
  const percentDelta =
    startPrice !== 0 ? Math.round(((endPrice - startPrice) / startPrice) * 10000) / 100 : 0;
  // Standard Gold (XAUUSD) convention: $0.10 = 1 pip (10 points = $1.00)
  const pips = Math.round((priceDelta / 0.1) * 10) / 10;
  const bars = Math.abs(Math.round(endIndex - startIndex));
  return { priceDelta, percentDelta, pips, bars };
}
