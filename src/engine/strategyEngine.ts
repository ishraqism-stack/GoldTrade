import type {
  Candle,
  EventMarker,
  KeyLevel,
  StrategyAnalysis,
  StrategyZone,
  Timeframe,
  TimeframeBias
} from './types';

function round2(v: number): number {
  return Math.round(v * 100) / 100;
}

export function computeATR(candles: Candle[], period = 14): number[] {
  const atr: number[] = new Array(candles.length).fill(0);
  if (candles.length === 0) return atr;
  let running = 0;

  for (let i = 0; i < candles.length; i++) {
    const c = candles[i];
    const prevClose = i > 0 ? candles[i - 1].close : c.open;
    const tr = Math.max(
      c.high - c.low,
      Math.abs(c.high - prevClose),
      Math.abs(c.low - prevClose)
    );
    if (i < period) {
      running += tr;
      atr[i] = running / (i + 1);
    } else {
      atr[i] = (atr[i - 1] * (period - 1) + tr) / period;
    }
  }
  return atr;
}

interface SwingPoint {
  index: number;
  price: number;
  type: 'high' | 'low';
}

export function findSwingPoints(candles: Candle[], lookback = 3): SwingPoint[] {
  const swings: SwingPoint[] = [];
  for (let i = lookback; i < candles.length - lookback; i++) {
    let isHigh = true;
    let isLow = true;
    for (let j = i - lookback; j <= i + lookback; j++) {
      if (j === i) continue;
      if (candles[j].high >= candles[i].high) isHigh = false;
      if (candles[j].low <= candles[i].low) isLow = false;
    }
    if (isHigh) {
      swings.push({ index: i, price: candles[i].high, type: 'high' });
    }
    if (isLow) {
      swings.push({ index: i, price: candles[i].low, type: 'low' });
    }
  }
  return swings;
}

/**
 * Evaluates structural trend bias (HH/HL vs LH/LL) on the recent swing series.
 */
export function evaluateTrendBias(candles: Candle[]): {
  bias: 'Bullish' | 'Bearish' | 'Pullback';
  note: string;
} {
  if (candles.length < 15) {
    return { bias: 'Pullback', note: 'Insufficient bars' };
  }
  const swings = findSwingPoints(candles, 3);
  const highs = swings.filter((s) => s.type === 'high').slice(-3);
  const lows = swings.filter((s) => s.type === 'low').slice(-3);

  const lastClose = candles[candles.length - 1].close;
  const emaFast =
    candles.slice(-10).reduce((acc, c) => acc + c.close, 0) / Math.min(10, candles.length);
  const emaSlow =
    candles.slice(-28).reduce((acc, c) => acc + c.close, 0) / Math.min(28, candles.length);

  if (highs.length >= 2 && lows.length >= 2) {
    const hh = highs[highs.length - 1].price > highs[highs.length - 2].price;
    const hl = lows[lows.length - 1].price > lows[lows.length - 2].price;
    const lh = highs[highs.length - 1].price < highs[highs.length - 2].price;
    const ll = lows[lows.length - 1].price < lows[lows.length - 2].price;

    if (hh && hl) {
      if (lastClose < emaFast) {
        return { bias: 'Pullback', note: 'Bullish HH/HL · Live retracement' };
      }
      return { bias: 'Bullish', note: 'Higher highs & higher lows' };
    }
    if (lh && ll) {
      if (lastClose > emaFast) {
        return { bias: 'Pullback', note: 'Bearish LH/LL · Retest rally' };
      }
      return { bias: 'Bearish', note: 'Lower highs & lower lows' };
    }
  }

  if (emaFast > emaSlow * 1.001) {
    return { bias: 'Bullish', note: 'Above structural mean' };
  }
  if (emaFast < emaSlow * 0.999) {
    return { bias: 'Bearish', note: 'Below structural mean' };
  }
  return { bias: 'Pullback', note: 'Balanced structural range' };
}

/**
 * 1. PWH / PWL / PDH / PDL Key Level Detector (Pages 9–10 of Strategy Book)
 * Computes exact Previous Day High/Low and Previous Week High/Low from D1/W1 candles
 * and classifies Scenario 1 (Rejection / Failure to Break) vs Scenario 2 (Breakout + Retest).
 */
export function detectKeyLevels(
  candles: Candle[],
  timeframe: Timeframe,
  d1Candles: Candle[],
  w1Candles: Candle[]
): { keyLevels: KeyLevel[]; levelZones: StrategyZone[] } {
  if (candles.length < 10) return { keyLevels: [], levelZones: [] };
  const lastCandle = candles[candles.length - 1];
  const currentTime = lastCandle.time;

  // Filter D1 & W1 up to currentTime (ensures Replay Mode never leaks future levels!)
  const validD1 = d1Candles.filter((c) => c.time <= currentTime);
  const validW1 = w1Candles.filter((c) => c.time <= currentTime);

  const prevDay = validD1.length >= 2 ? validD1[validD1.length - 2] : validD1[validD1.length - 1];
  const prevWeek = validW1.length >= 2 ? validW1[validW1.length - 2] : validW1[validW1.length - 1];

  const rawDefs: Array<{
    id: 'PWH' | 'PWL' | 'PDH' | 'PDL';
    label: string;
    price: number;
    scope: 'weekly' | 'daily';
    direction: 'bullish' | 'bearish';
    sourceTime: number;
  }> = [];

  if (prevWeek) {
    rawDefs.push(
      {
        id: 'PWH',
        label: 'PWH · Prev Week High',
        price: prevWeek.high,
        scope: 'weekly',
        direction: 'bearish',
        sourceTime: prevWeek.time
      },
      {
        id: 'PWL',
        label: 'PWL · Prev Week Low',
        price: prevWeek.low,
        scope: 'weekly',
        direction: 'bullish',
        sourceTime: prevWeek.time
      }
    );
  }

  if (prevDay && timeframe !== 'W1') {
    rawDefs.push(
      {
        id: 'PDH',
        label: 'PDH · Prev Day High',
        price: prevDay.high,
        scope: 'daily',
        direction: 'bearish',
        sourceTime: prevDay.time
      },
      {
        id: 'PDL',
        label: 'PDL · Prev Day Low',
        price: prevDay.low,
        scope: 'daily',
        direction: 'bullish',
        sourceTime: prevDay.time
      }
    );
  }

  const atr = computeATR(candles);
  const lastAtr = Math.max(0.5, atr[atr.length - 1] || 4);
  const keyLevels: KeyLevel[] = [];
  const levelZones: StrategyZone[] = [];

  for (const def of rawDefs) {
    // Find approximate origin index on active timeframe
    let originIdx = Math.max(0, candles.length - 48);
    for (let i = 0; i < candles.length; i++) {
      if (candles[i].time >= def.sourceTime) {
        originIdx = i;
        break;
      }
    }

    // Evaluate reaction on bars after origin
    const recentSlice = candles.slice(Math.max(originIdx, candles.length - 36));
    let reaction: KeyLevel['reaction'] = 'Pending';
    let reactionIdx = candles.length - 1;
    let isBreakout = false;

    const isHighLevel = def.id === 'PDH' || def.id === 'PWH';
    for (let k = 0; k < recentSlice.length; k++) {
      const c = recentSlice[k];
      const globalIdx = candles.length - recentSlice.length + k;
      if (isHighLevel) {
        if (c.high > def.price && c.close < def.price) {
          reaction = 'Rejection';
          reactionIdx = globalIdx;
        } else if (c.close > def.price + lastAtr * 0.25) {
          reaction = 'Breakout + Retest';
          reactionIdx = globalIdx;
          isBreakout = true;
        }
      } else {
        if (c.low < def.price && c.close > def.price) {
          reaction = 'Rejection';
          reactionIdx = globalIdx;
        } else if (c.close < def.price - lastAtr * 0.25) {
          reaction = 'Breakout + Retest';
          reactionIdx = globalIdx;
          isBreakout = true;
        }
      }
    }

    const effectiveDirection: 'bullish' | 'bearish' = isHighLevel
      ? isBreakout
        ? 'bullish'
        : 'bearish'
      : isBreakout
        ? 'bearish'
        : 'bullish';

    keyLevels.push({
      id: def.id,
      label: def.label,
      price: def.price,
      originIndex: originIdx,
      scope: def.scope,
      reaction,
      direction: effectiveDirection
    });

    const band = Math.max(lastAtr * 0.22, 1.2);
    const entry = def.price;
    const stopDist = Math.max(lastAtr * 1.15, 4.5);
    const stopLoss =
      effectiveDirection === 'bullish' ? round2(entry - stopDist) : round2(entry + stopDist);
    const target1 =
      effectiveDirection === 'bullish'
        ? round2(entry + stopDist * 1.8)
        : round2(entry - stopDist * 1.8);
    const target2 =
      effectiveDirection === 'bullish'
        ? round2(entry + stopDist * 3.0)
        : round2(entry - stopDist * 3.0);

    const markers: EventMarker[] =
      reaction !== 'Pending'
        ? [
            {
              index: reactionIdx,
              price: def.price,
              label: reaction === 'Rejection' ? `${def.id} Reject` : `${def.id} Break`,
              kind: reaction === 'Rejection' ? 'reject' : 'break'
            }
          ]
        : [];

    levelZones.push({
      id: `hl-${def.id}-${timeframe}`,
      type: 'HL_LEVEL',
      subType: def.id,
      direction: effectiveDirection,
      timeframe,
      startIndex: originIdx,
      endIndex: candles.length - 1,
      extendRight: true,
      priceHigh: round2(def.price + band),
      priceLow: round2(def.price - band),
      midPrice: def.price,
      label: `${def.id} (${reaction})`,
      shortLabel: def.id,
      status: reaction === 'Pending' ? 'active' : 'tested',
      approach: reaction === 'Pending' ? 'Resting Orders' : reaction,
      entryPrice: round2(entry),
      stopLoss,
      target1,
      target2,
      riskReward: 3.0,
      rationale:
        reaction === 'Breakout + Retest'
          ? `Scenario 2 (Breakout + Retest): Strong close beyond ${def.id} (${def.price.toFixed(2)}). Watch for a live pullback to this broken level or aligned GRBRK node.`
          : reaction === 'Rejection'
            ? `Scenario 1 (Rejection): Price tested ${def.id} (${def.price.toFixed(2)}) and failed to hold beyond it, leaving an opposite-direction confirmation close.`
            : `${def.label} at ${def.price.toFixed(2)} holds pending stop and breakout orders. Monitor for Scenario 1 Rejection or Scenario 2 Breakout + Retest.`,
      checklist: [
        `Level: ${def.label} at $${def.price.toFixed(2)}`,
        `Active mode: ${reaction}`,
        'Confirm full-bodied close before entering on pullback'
      ],
      referenceLine: {
        startIndex: originIdx,
        startPrice: def.price,
        endIndex: candles.length - 1,
        endPrice: def.price,
        label: def.id,
        style: def.scope === 'weekly' ? 'solid' : 'dashed'
      },
      markers
    });
  }

  return { keyLevels, levelZones };
}

/**
 * 2. RTP (Return to Pivot) + Floating Node (FN) Detector (Pages 1–2 of Strategy Book)
 * Identifies major swing pivots that launched an impulse leg, marks the pivot bar inner zone,
 * classifies how price approached (CP Compression Price, Quick Spike, or Settlement Pivot),
 * and identifies the 50% Floating Node (FN) inside the impulse long bar.
 */
export function detectRTPZones(candles: Candle[], timeframe: Timeframe): StrategyZone[] {
  if (candles.length < 25) return [];
  const atr = computeATR(candles);
  const swings = findSwingPoints(candles, 3);
  const zones: StrategyZone[] = [];

  // Scan recent structural swings (most relevant window)
  const minIdx = Math.max(4, candles.length - 165);
  const candidates = swings.filter((s) => s.index >= minIdx && s.index < candles.length - 5);

  for (const sw of candidates) {
    const pivotBar = candles[sw.index];
    const localAtr = Math.max(0.6, atr[sw.index] || 3);

    // Measure impulse leg departing from the pivot over the next 3..10 bars
    let maxDeparture = 0;
    let longestBarIdx = sw.index + 1;
    let longestBarRange = 0;

    const scanEnd = Math.min(candles.length - 1, sw.index + 10);
    for (let k = sw.index + 1; k <= scanEnd; k++) {
      const c = candles[k];
      const dep = sw.type === 'low' ? c.high - pivotBar.low : pivotBar.high - c.low;
      if (dep > maxDeparture) maxDeparture = dep;
      const body = Math.abs(c.close - c.open);
      if (body > longestBarRange) {
        longestBarRange = body;
        longestBarIdx = k;
      }
    }

    // Pivot must have launched a meaningful impulse leg (> 2.2x ATR)
    if (maxDeparture < localAtr * 2.2) continue;

    // Inner RTP zone: whole pivot bar (or body+wick capped at 1.4*ATR for precision)
    const isBullish = sw.type === 'low';
    const rawHigh = isBullish
      ? Math.min(pivotBar.high, pivotBar.low + localAtr * 1.15)
      : pivotBar.high;
    const rawLow = isBullish
      ? pivotBar.low
      : Math.max(pivotBar.low, pivotBar.high - localAtr * 1.15);
    const priceHigh = round2(Math.max(rawHigh, rawLow + localAtr * 0.28));
    const priceLow = round2(rawLow);
    const midPrice = round2((priceHigh + priceLow) / 2);

    // Floating Node (FN) at 50% of the impulse long bar
    const longBar = candles[longestBarIdx];
    const fnPrice = longBar ? round2((longBar.open + longBar.close) / 2) : undefined;

    // Check if price returned to this RTP node and classify arrival (CP, Spike, Settlement Pivot)
    let returnIdx = -1;
    let approach = 'Awaiting Return';
    let status: StrategyZone['status'] = 'active';
    let livePullbackHit = false;

    for (let k = sw.index + 5; k < candles.length; k++) {
      const c = candles[k];
      const touches = isBullish ? c.low <= priceHigh : c.high >= priceLow;
      const broken = isBullish ? c.close < priceLow - localAtr * 0.6 : c.close > priceHigh + localAtr * 0.6;

      if (broken) {
        status = 'mitigated';
        break;
      }

      if (touches && returnIdx === -1) {
        returnIdx = k;
        status = 'tested';

        // Inspect 4 bars leading into returnIdx to classify CP vs Spike vs Settlement Pivot
        const leadBars = candles.slice(Math.max(sw.index + 2, k - 4), k);
        const avgLeadRange =
          leadBars.reduce((acc, b) => acc + (b.high - b.low), 0) / Math.max(1, leadBars.length);
        const entryBarRange = c.high - c.low;

        if (entryBarRange > localAtr * 1.55) {
          approach = 'Spike (Liquidity)';
        } else if (avgLeadRange < localAtr * 0.95) {
          approach = 'CP (Compression Price)';
        } else {
          approach = 'Settlement Pivot';
        }

        // Check for live pullback reaction after returnIdx
        const afterEnd = Math.min(candles.length - 1, k + 6);
        for (let m = k; m <= afterEnd; m++) {
          const reactionMove = isBullish
            ? candles[m].close - priceHigh
            : priceLow - candles[m].close;
          if (reactionMove > localAtr * 1.0) {
            livePullbackHit = true;
            if (reactionMove > localAtr * 2.4) status = 'target_hit';
            break;
          }
        }
      }
    }

    if (status === 'mitigated') continue;

    const entryPrice = isBullish ? priceHigh : priceLow;
    const stopBuffer = Math.max(localAtr * 0.35, 1.5);
    const stopLoss = isBullish ? round2(priceLow - stopBuffer) : round2(priceHigh + stopBuffer);
    const risk = Math.max(1.2, Math.abs(entryPrice - stopLoss));
    const target1 = isBullish ? round2(entryPrice + risk * 2.0) : round2(entryPrice - risk * 2.0);
    const target2 = isBullish ? round2(entryPrice + risk * 3.2) : round2(entryPrice - risk * 3.2);

    const markers: EventMarker[] = [];
    if (returnIdx !== -1) {
      markers.push({
        index: returnIdx,
        price: isBullish ? candles[returnIdx].low : candles[returnIdx].high,
        label: approach.startsWith('CP') ? 'CP → RTP' : approach.startsWith('Spike') ? 'Spike → RTP' : 'RTP Test',
        kind: livePullbackHit ? 'pullback' : 'confirm'
      });
    }

    zones.push({
      id: `rtp-${timeframe}-${sw.index}`,
      type: 'RTP',
      subType: 'RTP_PIVOT',
      direction: isBullish ? 'bullish' : 'bearish',
      timeframe,
      startIndex: sw.index,
      endIndex: returnIdx !== -1 ? Math.min(candles.length - 1, returnIdx + 12) : candles.length - 1,
      extendRight: returnIdx === -1,
      priceHigh,
      priceLow,
      midPrice,
      midNodePrice: fnPrice,
      midNodeLabel: fnPrice ? 'FN 50%' : undefined,
      label: `${isBullish ? 'Bullish' : 'Bearish'} RTP · ${approach}`,
      shortLabel: returnIdx !== -1 && approach.startsWith('CP') ? 'RTP (CP)' : 'RTP',
      status,
      approach,
      entryPrice: round2(entryPrice),
      stopLoss,
      target1,
      target2,
      riskReward: 3.2,
      rationale: `${isBullish ? 'Demand' : 'Supply'} RTP origin of a ${maxDeparture.toFixed(1)} pt impulse leg. ${
        returnIdx !== -1
          ? `Price returned via ${approach}${livePullbackHit ? ' and delivered a confirmed live pullback' : ''}.`
          : 'Unmitigated inner pivot node awaiting CP, Spike, or Settlement Pivot return.'
      }`,
      checklist: [
        `Origin pivot zone: $${priceLow.toFixed(2)} – $${priceHigh.toFixed(2)}`,
        `Arrival behavior: ${approach}`,
        fnPrice ? `Floating Node (50% impulse bar): $${fnPrice.toFixed(2)}` : 'Wait for key bar / pin bar confirmation'
      ],
      markers
    });
  }

  // Keep highest-quality non-overlapping recent RTP zones (max 4)
  return dedupeZonesByPrice(zones, 4);
}

/**
 * 3. Liquidity Pool (LP) Detector (Pages 3–4 of Strategy Book)
 * Detects clean major swing highs/lows where price sweeps (penetrates) behind the level,
 * then prints a full-bodied confirmation close back inside, creating a 50% candle-close pullback entry node.
 */
export function detectLiquidityPools(candles: Candle[], timeframe: Timeframe): StrategyZone[] {
  if (candles.length < 30) return [];
  const atr = computeATR(candles);
  const swings = findSwingPoints(candles, 4);
  const zones: StrategyZone[] = [];

  const minIdx = Math.max(4, candles.length - 180);
  const refSwings = swings.filter((s) => s.index >= minIdx && s.index < candles.length - 6);

  for (const sw of refSwings) {
    const localAtr = Math.max(0.6, atr[sw.index] || 3);
    const isHigh = sw.type === 'high';
    const levelPrice = sw.price;

    // Scan forward for a liquidity hunt (penetration) + confirmation close back inside
    let sweepIdx = -1;
    let confirmIdx = -1;

    for (let k = sw.index + 4; k < candles.length; k++) {
      const c = candles[k];
      if (isHigh) {
        if (c.high > levelPrice + localAtr * 0.12) {
          // Penetration detected
          if (c.close < levelPrice) {
            // Single-bar sweep + close back inside
            sweepIdx = k;
            confirmIdx = k;
            break;
          }
          // Check next 1-3 bars for full-bodied close back below levelPrice
          for (let m = k + 1; m <= Math.min(candles.length - 1, k + 3); m++) {
            const cm = candles[m];
            const bodyRatio = Math.abs(cm.close - cm.open) / Math.max(0.01, cm.high - cm.low);
            if (cm.close < levelPrice && cm.close < cm.open && bodyRatio >= 0.42) {
              sweepIdx = k;
              confirmIdx = m;
              break;
            }
          }
          break;
        }
      } else {
        if (c.low < levelPrice - localAtr * 0.12) {
          if (c.close > levelPrice) {
            sweepIdx = k;
            confirmIdx = k;
            break;
          }
          for (let m = k + 1; m <= Math.min(candles.length - 1, k + 3); m++) {
            const cm = candles[m];
            const bodyRatio = Math.abs(cm.close - cm.open) / Math.max(0.01, cm.high - cm.low);
            if (cm.close > levelPrice && cm.close > cm.open && bodyRatio >= 0.42) {
              sweepIdx = k;
              confirmIdx = m;
              break;
            }
          }
          break;
        }
      }
    }

    if (sweepIdx === -1 || confirmIdx === -1) continue;

    const confirmBar = candles[confirmIdx];
    const sweepBar = candles[sweepIdx];
    const closeNodeMid = round2((confirmBar.open + confirmBar.close) / 2);
    const band = Math.max(localAtr * 0.32, Math.abs(confirmBar.close - confirmBar.open) * 0.25);

    const isBullish = !isHigh;
    const extremeWick = isHigh
      ? Math.max(sweepBar.high, confirmBar.high)
      : Math.min(sweepBar.low, confirmBar.low);

    const stopLoss = isBullish
      ? round2(extremeWick - Math.max(localAtr * 0.25, 1.2))
      : round2(extremeWick + Math.max(localAtr * 0.25, 1.2));
    const entryPrice = closeNodeMid;
    const risk = Math.max(1.5, Math.abs(entryPrice - stopLoss));
    const target1 = isBullish ? round2(entryPrice + risk * 1.8) : round2(entryPrice - risk * 1.8);
    const target2 = isBullish ? round2(entryPrice + risk * 3.0) : round2(entryPrice - risk * 3.0);

    // Check if pullback to 50% node occurred & whether target hit
    let status: StrategyZone['status'] = 'active';
    let pullbackIdx = -1;
    for (let m = confirmIdx + 1; m < candles.length; m++) {
      const cm = candles[m];
      if (
        pullbackIdx === -1 &&
        ((isBullish && cm.low <= entryPrice + band) || (!isBullish && cm.high >= entryPrice - band))
      ) {
        pullbackIdx = m;
        status = 'tested';
      }
      if (pullbackIdx !== -1) {
        if ((isBullish && cm.high >= target1) || (!isBullish && cm.low <= target1)) {
          status = 'target_hit';
        }
      }
    }

    const markers: EventMarker[] = [
      {
        index: sweepIdx,
        price: extremeWick,
        label: 'LP Sweep',
        kind: 'sweep'
      },
      {
        index: confirmIdx,
        price: confirmBar.close,
        label: 'Confirm Close',
        kind: 'confirm'
      }
    ];
    if (pullbackIdx !== -1) {
      markers.push({
        index: pullbackIdx,
        price: entryPrice,
        label: '50% Entry',
        kind: 'pullback'
      });
    }

    zones.push({
      id: `lp-${timeframe}-${sw.index}-${sweepIdx}`,
      type: 'LP',
      subType: isHigh ? 'LP_SWEEP_HIGH' : 'LP_SWEEP_LOW',
      direction: isBullish ? 'bullish' : 'bearish',
      timeframe,
      startIndex: confirmIdx,
      endIndex: Math.min(candles.length - 1, confirmIdx + 24),
      extendRight: confirmIdx > candles.length - 30,
      priceHigh: round2(closeNodeMid + band),
      priceLow: round2(closeNodeMid - band),
      midPrice: closeNodeMid,
      midNodePrice: closeNodeMid,
      midNodeLabel: '50% Close Node',
      label: `LP ${isHigh ? 'High' : 'Low'} Sweep · ${isBullish ? 'Long' : 'Short'} 50% Node`,
      shortLabel: isHigh ? 'LP High' : 'LP Low',
      status,
      approach: 'Sweep + Close',
      entryPrice,
      stopLoss,
      target1,
      target2,
      riskReward: 3.0,
      rationale: `Liquidity collected behind ${timeframe} ${isHigh ? 'high' : 'low'} ($${levelPrice.toFixed(2)}) via wick to $${extremeWick.toFixed(2)}, followed by a confirmation close back inside. Pullback entry sits at the 50% close-candle node ($${closeNodeMid.toFixed(2)}).`,
      checklist: [
        `Swept ${timeframe} level: $${levelPrice.toFixed(2)}`,
        `Confirmation close bar 50% node: $${closeNodeMid.toFixed(2)}`,
        'Patience for pullback after close (stop sits beyond hunt wick)'
      ],
      referenceLine: {
        startIndex: sw.index,
        startPrice: levelPrice,
        endIndex: sweepIdx,
        endPrice: levelPrice,
        label: `LP ${timeframe}`,
        style: 'dotted'
      },
      markers
    });
  }

  return dedupeZonesByPrice(zones, 3);
}

/**
 * 4. GRBRK (Breakout Decision Node) Detector (Pages 5–7 of Strategy Book)
 * Detects clean structural swing breakouts and maps both the Mid-Leg Node (mid-leg accumulation)
 * and the originating RTP Decision Node of the breakout leg.
 */
export function detectGRBRK(candles: Candle[], timeframe: Timeframe): StrategyZone[] {
  if (candles.length < 30) return [];
  const atr = computeATR(candles);
  const swings = findSwingPoints(candles, 4);
  const zones: StrategyZone[] = [];

  const minIdx = Math.max(4, candles.length - 170);
  const refSwings = swings.filter((s) => s.index >= minIdx && s.index < candles.length - 6);

  for (const sw of refSwings) {
    const localAtr = Math.max(0.6, atr[sw.index] || 3);
    const isHigh = sw.type === 'high';
    const level = sw.price;

    // Find first strong breakout close beyond the swing level
    let breakIdx = -1;
    for (let k = sw.index + 4; k < candles.length - 2; k++) {
      const c = candles[k];
      const body = Math.abs(c.close - c.open);
      if (isHigh && c.close > level + localAtr * 0.35 && body > localAtr * 0.45) {
        breakIdx = k;
        break;
      }
      if (!isHigh && c.close < level - localAtr * 0.35 && body > localAtr * 0.45) {
        breakIdx = k;
        break;
      }
    }

    if (breakIdx === -1) continue;

    // Trace back the breakout leg origin (lowest low before bullish break, highest high before bearish break)
    const lookbackStart = Math.max(sw.index, breakIdx - 18);
    let originIdx = lookbackStart;
    for (let m = lookbackStart; m < breakIdx; m++) {
      if (isHigh && candles[m].low < candles[originIdx].low) originIdx = m;
      if (!isHigh && candles[m].high > candles[originIdx].high) originIdx = m;
    }

    const legSpan = breakIdx - originIdx;
    if (legSpan < 2) continue;

    // Mid-Leg Node: candle near the midpoint of the breakout leg with smallest body/pause (order accumulation)
    const midStart = originIdx + Math.max(1, Math.floor(legSpan * 0.3));
    const midEnd = Math.max(midStart, breakIdx - 1);
    let midIdx = midStart;
    let smallestBody = Infinity;
    for (let m = midStart; m <= midEnd; m++) {
      const body = Math.abs(candles[m].close - candles[m].open);
      if (body < smallestBody) {
        smallestBody = body;
        midIdx = m;
      }
    }

    const midBar = candles[midIdx];
    const priceHigh = round2(midBar.high);
    const priceLow = round2(midBar.low);
    const midPrice = round2((priceHigh + priceLow) / 2);

    // Check for live pullback to the Mid-Leg Node
    let pullbackIdx = -1;
    let status: StrategyZone['status'] = 'active';
    for (let m = breakIdx + 1; m < candles.length; m++) {
      const cm = candles[m];
      const touched = isHigh ? cm.low <= priceHigh : cm.high >= priceLow;
      const broken = isHigh ? cm.close < priceLow - localAtr * 0.9 : cm.close > priceHigh + localAtr * 0.9;
      if (broken) {
        status = 'mitigated';
        break;
      }
      if (touched && pullbackIdx === -1) {
        pullbackIdx = m;
        status = 'tested';
      }
    }
    if (status === 'mitigated') continue;

    const direction = isHigh ? 'bullish' : 'bearish';
    const entryPrice = isHigh ? priceHigh : priceLow;
    const stopLoss = isHigh
      ? round2(Math.min(priceLow, candles[originIdx].low) - localAtr * 0.3)
      : round2(Math.max(priceHigh, candles[originIdx].high) + localAtr * 0.3);
    const risk = Math.max(1.8, Math.abs(entryPrice - stopLoss));
    const target1 = isHigh ? round2(entryPrice + risk * 1.6) : round2(entryPrice - risk * 1.6);
    const target2 = isHigh ? round2(entryPrice + risk * 2.6) : round2(entryPrice - risk * 2.6);

    const originRtpPrice = round2((candles[originIdx].high + candles[originIdx].low) / 2);

    const markers: EventMarker[] = [
      {
        index: breakIdx,
        price: level,
        label: 'GRBRK Break',
        kind: 'break'
      }
    ];
    if (pullbackIdx !== -1) {
      markers.push({
        index: pullbackIdx,
        price: entryPrice,
        label: 'Mid-Node Pullback',
        kind: 'pullback'
      });
    }

    zones.push({
      id: `grbrk-${timeframe}-${breakIdx}`,
      type: 'GRBRK',
      subType: 'GRBRK_MID',
      direction,
      timeframe,
      startIndex: midIdx,
      endIndex: candles.length - 1,
      extendRight: true,
      priceHigh,
      priceLow,
      midPrice,
      midNodePrice: originRtpPrice,
      midNodeLabel: 'Leg RTP',
      label: `GRBRK Mid-Leg Node · ${isHigh ? 'Bullish' : 'Bearish'} Break`,
      shortLabel: 'GRBRK Mid',
      status,
      approach: 'Breakout + Retest',
      entryPrice: round2(entryPrice),
      stopLoss,
      target1,
      target2,
      riskReward: 2.6,
      rationale: `Decision node inside the ${direction} leg that broke $${level.toFixed(2)}. Price commonly gives a live pullback to this Mid-Leg accumulation node first, with the leg RTP resting at $${originRtpPrice.toFixed(2)}.`,
      checklist: [
        `Broken structural level: $${level.toFixed(2)}`,
        `Mid-Leg decision zone: $${priceLow.toFixed(2)} – $${priceHigh.toFixed(2)}`,
        `Deep leg RTP backup node: $${originRtpPrice.toFixed(2)}`
      ],
      referenceLine: {
        startIndex: sw.index,
        startPrice: level,
        endIndex: breakIdx,
        endPrice: level,
        label: 'Broken Level',
        style: 'dashed'
      },
      markers
    });
  }

  return dedupeZonesByPrice(zones, 3);
}

/**
 * 5. Kink Candle (KINK) Detector (Page 8 of Strategy Book)
 * Detects 1–2 compact-body congestion candles immediately followed by an Impulse Leg
 * (> 1.85x ATR directional rally or drop) breaking prior momentum.
 */
export function detectKinkCandles(candles: Candle[], timeframe: Timeframe): StrategyZone[] {
  if (candles.length < 20) return [];
  const atr = computeATR(candles);
  const zones: StrategyZone[] = [];

  const startScan = Math.max(5, candles.length - 150);
  for (let i = startScan; i < candles.length - 4; i++) {
    const localAtr = Math.max(0.6, atr[i] || 3);
    const c1 = candles[i];
    const c2 = candles[i + 1];
    const body1 = Math.abs(c1.close - c1.open);
    const body2 = Math.abs(c2.close - c2.open);

    // Compact congestion bar(s): 1 or 2 bars with small body (< 42% of ATR)
    const isOneBarKink = body1 < localAtr * 0.42 && c1.high - c1.low < localAtr * 1.05;
    const isTwoBarKink =
      isOneBarKink && body2 < localAtr * 0.45 && c2.high - c2.low < localAtr * 1.1;

    if (!isOneBarKink) continue;

    const kinkEnd = isTwoBarKink ? i + 1 : i;
    const zoneHigh = round2(isTwoBarKink ? Math.max(c1.high, c2.high) : c1.high);
    const zoneLow = round2(isTwoBarKink ? Math.min(c1.low, c2.low) : c1.low);

    // Check immediate 2-3 bar Impulse Leg departing from the Kink Candle
    const imp1 = candles[kinkEnd + 1];
    const imp2 = candles[Math.min(candles.length - 1, kinkEnd + 2)];
    const imp3 = candles[Math.min(candles.length - 1, kinkEnd + 3)];

    const upMove = Math.max(imp1.close, imp2.close, imp3.close) - zoneHigh;
    const downMove = zoneLow - Math.min(imp1.close, imp2.close, imp3.close);

    let direction: 'bullish' | 'bearish' | null = null;
    if (upMove > localAtr * 1.85 && imp1.close > imp1.open) direction = 'bullish';
    else if (downMove > localAtr * 1.85 && imp1.close < imp1.open) direction = 'bearish';

    if (!direction) continue;

    // Check if later mitigated
    let status: StrategyZone['status'] = 'active';
    let retestIdx = -1;
    for (let m = kinkEnd + 3; m < candles.length; m++) {
      const cm = candles[m];
      if (direction === 'bullish') {
        if (cm.close < zoneLow - localAtr * 0.5) {
          status = 'mitigated';
          break;
        }
        if (cm.low <= zoneHigh && retestIdx === -1) {
          retestIdx = m;
          status = 'tested';
        }
      } else {
        if (cm.close > zoneHigh + localAtr * 0.5) {
          status = 'mitigated';
          break;
        }
        if (cm.high >= zoneLow && retestIdx === -1) {
          retestIdx = m;
          status = 'tested';
        }
      }
    }

    if (status === 'mitigated') continue;

    const entryPrice = direction === 'bullish' ? zoneHigh : zoneLow;
    const stopLoss =
      direction === 'bullish'
        ? round2(zoneLow - Math.max(localAtr * 0.3, 1.2))
        : round2(zoneHigh + Math.max(localAtr * 0.3, 1.2));
    const risk = Math.max(1.2, Math.abs(entryPrice - stopLoss));
    const target1 =
      direction === 'bullish' ? round2(entryPrice + risk * 2.0) : round2(entryPrice - risk * 2.0);
    const target2 =
      direction === 'bullish' ? round2(entryPrice + risk * 3.5) : round2(entryPrice - risk * 3.5);

    const markers: EventMarker[] = [
      {
        index: kinkEnd + 1,
        price: direction === 'bullish' ? imp1.high : imp1.low,
        label: direction === 'bullish' ? 'Impulse Rally' : 'Impulse Drop',
        kind: 'impulse'
      }
    ];
    if (retestIdx !== -1) {
      markers.push({
        index: retestIdx,
        price: entryPrice,
        label: 'KINK Test',
        kind: 'pullback'
      });
    }

    zones.push({
      id: `kink-${timeframe}-${i}`,
      type: 'KINK',
      subType: 'KINK_CONGESTION',
      direction,
      timeframe,
      startIndex: i,
      endIndex: Math.min(candles.length - 1, retestIdx !== -1 ? retestIdx + 10 : candles.length - 1),
      extendRight: retestIdx === -1,
      priceHigh: zoneHigh,
      priceLow: zoneLow,
      midPrice: round2((zoneHigh + zoneLow) / 2),
      label: `Kink Candle (${isTwoBarKink ? '2-Bar' : '1-Bar'}) · ${direction === 'bullish' ? 'Rally' : 'Drop'} Base`,
      shortLabel: 'KINK',
      status,
      approach: 'Impulse Trigger',
      entryPrice: round2(entryPrice),
      stopLoss,
      target1,
      target2,
      riskReward: 3.5,
      rationale: `${isTwoBarKink ? 'Two-candle' : 'Single-candle'} controlled pause storing energy prior to a ${(direction === 'bullish' ? upMove : downMove).toFixed(1)} pt ${direction === 'bullish' ? 'Rally' : 'Drop'} impulse leg. Drop one timeframe to refine the micro-structure.`,
      checklist: [
        `Compact base: $${zoneLow.toFixed(2)} – $${zoneHigh.toFixed(2)}`,
        `Confirmed ${direction === 'bullish' ? 'Impulse Rally' : 'Impulse Drop'} breaking prior momentum`,
        'Acts as Trigger Point for Mid-Range or RTP reactions'
      ],
      markers
    });

    i += 4; // Skip adjacent bars in same congestion
  }

  return dedupeZonesByPrice(zones, 3);
}

/**
 * 6. Trend Node Detector (Page 11 of Strategy Book)
 * Fits valid swing-to-swing trendlines, detects decisive dynamic trendline breaks,
 * and marks the Trend Node Zone (last compression / order accumulation before the break).
 */
export function detectTrendNodes(candles: Candle[], timeframe: Timeframe): StrategyZone[] {
  if (candles.length < 35) return [];
  const atr = computeATR(candles);
  const swings = findSwingPoints(candles, 3);
  const zones: StrategyZone[] = [];

  const minIdx = Math.max(4, candles.length - 165);
  const recentHighs = swings.filter((s) => s.type === 'high' && s.index >= minIdx);
  const recentLows = swings.filter((s) => s.type === 'low' && s.index >= minIdx);

  // Check descending trendlines (connecting lower highs) broken bullishly
  for (let a = 0; a < recentHighs.length - 1; a++) {
    for (let b = a + 1; b < recentHighs.length; b++) {
      const p1 = recentHighs[a];
      const p2 = recentHighs[b];
      if (p2.index - p1.index < 6 || p2.index - p1.index > 65) continue;
      if (p2.price >= p1.price) continue; // Must slope down

      const slope = (p2.price - p1.price) / (p2.index - p1.index);
      // Validate no major close breaches between p1 and p2
      let clean = true;
      for (let k = p1.index + 1; k < p2.index; k++) {
        const lineY = p1.price + slope * (k - p1.index);
        if (candles[k].close > lineY + atr[k] * 0.35) {
          clean = false;
          break;
        }
      }
      if (!clean) continue;

      // Find decisive bullish breakout above trendline after p2
      let breakIdx = -1;
      for (let k = p2.index + 2; k < Math.min(candles.length - 1, p2.index + 38); k++) {
        const lineY = p1.price + slope * (k - p1.index);
        if (candles[k].close > lineY + atr[k] * 0.45 && candles[k].close > candles[k].open) {
          breakIdx = k;
          break;
        }
      }
      if (breakIdx === -1) continue;

      // Trend Node Zone: last compression / swing low base 1..5 bars prior to breakIdx
      let nodeIdx = Math.max(p2.index, breakIdx - 3);
      for (let m = Math.max(p2.index, breakIdx - 5); m < breakIdx; m++) {
        if (candles[m].low < candles[nodeIdx].low) nodeIdx = m;
      }
      const nb = candles[nodeIdx];
      const localAtr = Math.max(0.6, atr[nodeIdx] || 3);
      const priceHigh = round2(Math.max(nb.high, nb.low + localAtr * 0.45));
      const priceLow = round2(nb.low);
      const breakLinePrice = round2(p1.price + slope * (breakIdx - p1.index));

      let retestIdx = -1;
      let status: StrategyZone['status'] = 'active';
      for (let m = breakIdx + 2; m < candles.length; m++) {
        if (candles[m].low <= priceHigh && candles[m].close >= priceLow) {
          retestIdx = m;
          status = 'tested';
          break;
        }
      }

      const entryPrice = priceHigh;
      const stopLoss = round2(priceLow - Math.max(localAtr * 0.35, 1.5));
      const risk = Math.max(1.5, Math.abs(entryPrice - stopLoss));

      zones.push({
        id: `trend-bull-${timeframe}-${p1.index}-${breakIdx}`,
        type: 'TREND_NODE',
        subType: 'TREND_NODE',
        direction: 'bullish',
        timeframe,
        startIndex: nodeIdx,
        endIndex: candles.length - 1,
        extendRight: true,
        priceHigh,
        priceLow,
        midPrice: round2((priceHigh + priceLow) / 2),
        label: 'Bullish Trend Node · Downtrend Break',
        shortLabel: 'Trend Node',
        status,
        approach: 'Trendline Break',
        entryPrice,
        stopLoss,
        target1: round2(entryPrice + risk * 2.0),
        target2: round2(entryPrice + risk * 3.2),
        riskReward: 3.2,
        rationale: `Valid descending trendline broken cleanly at $${breakLinePrice.toFixed(2)}. The Trend Node Zone ($${priceLow.toFixed(2)}–$${priceHigh.toFixed(2)}) marks the final compression accumulation that launched the break.`,
        checklist: [
          'Validated descending trendline across swing highs',
          `Dynamic break confirmed at $${breakLinePrice.toFixed(2)}`,
          `Enter long on pullback into Trend Node ($${priceLow.toFixed(2)} – $${priceHigh.toFixed(2)})`
        ],
        referenceLine: {
          startIndex: p1.index,
          startPrice: p1.price,
          endIndex: breakIdx + 2,
          endPrice: round2(p1.price + slope * (breakIdx + 2 - p1.index)),
          label: 'Downtrend Line',
          style: 'solid'
        },
        markers: [
          {
            index: breakIdx,
            price: breakLinePrice,
            label: 'TL Break',
            kind: 'break'
          },
          ...(retestIdx !== -1
            ? [
                {
                  index: retestIdx,
                  price: entryPrice,
                  label: 'Node Retest',
                  kind: 'pullback' as const
                }
              ]
            : [])
        ]
      });
      break;
    }
    if (zones.length >= 1) break;
  }

  // Check ascending trendlines (connecting higher lows) broken bearishly
  for (let a = 0; a < recentLows.length - 1; a++) {
    for (let b = a + 1; b < recentLows.length; b++) {
      const p1 = recentLows[a];
      const p2 = recentLows[b];
      if (p2.index - p1.index < 6 || p2.index - p1.index > 65) continue;
      if (p2.price <= p1.price) continue; // Must slope up

      const slope = (p2.price - p1.price) / (p2.index - p1.index);
      let clean = true;
      for (let k = p1.index + 1; k < p2.index; k++) {
        const lineY = p1.price + slope * (k - p1.index);
        if (candles[k].close < lineY - atr[k] * 0.35) {
          clean = false;
          break;
        }
      }
      if (!clean) continue;

      let breakIdx = -1;
      for (let k = p2.index + 2; k < Math.min(candles.length - 1, p2.index + 38); k++) {
        const lineY = p1.price + slope * (k - p1.index);
        if (candles[k].close < lineY - atr[k] * 0.45 && candles[k].close < candles[k].open) {
          breakIdx = k;
          break;
        }
      }
      if (breakIdx === -1) continue;

      let nodeIdx = Math.max(p2.index, breakIdx - 3);
      for (let m = Math.max(p2.index, breakIdx - 5); m < breakIdx; m++) {
        if (candles[m].high > candles[nodeIdx].high) nodeIdx = m;
      }
      const nb = candles[nodeIdx];
      const localAtr = Math.max(0.6, atr[nodeIdx] || 3);
      const priceHigh = round2(nb.high);
      const priceLow = round2(Math.min(nb.low, nb.high - localAtr * 0.45));
      const breakLinePrice = round2(p1.price + slope * (breakIdx - p1.index));

      let retestIdx = -1;
      let status: StrategyZone['status'] = 'active';
      for (let m = breakIdx + 2; m < candles.length; m++) {
        if (candles[m].high >= priceLow && candles[m].close <= priceHigh) {
          retestIdx = m;
          status = 'tested';
          break;
        }
      }

      const entryPrice = priceLow;
      const stopLoss = round2(priceHigh + Math.max(localAtr * 0.35, 1.5));
      const risk = Math.max(1.5, Math.abs(stopLoss - entryPrice));

      zones.push({
        id: `trend-bear-${timeframe}-${p1.index}-${breakIdx}`,
        type: 'TREND_NODE',
        subType: 'TREND_NODE',
        direction: 'bearish',
        timeframe,
        startIndex: nodeIdx,
        endIndex: candles.length - 1,
        extendRight: true,
        priceHigh,
        priceLow,
        midPrice: round2((priceHigh + priceLow) / 2),
        label: 'Bearish Trend Node · Uptrend Break',
        shortLabel: 'Trend Node',
        status,
        approach: 'Trendline Break',
        entryPrice,
        stopLoss,
        target1: round2(entryPrice - risk * 2.0),
        target2: round2(entryPrice - risk * 3.2),
        riskReward: 3.2,
        rationale: `Valid ascending trendline broken decisively at $${breakLinePrice.toFixed(2)}. Return to the originating Trend Node Zone ($${priceLow.toFixed(2)}–$${priceHigh.toFixed(2)}) offers a high-probability short continuation.`,
        checklist: [
          'Validated ascending trendline across swing lows',
          `Dynamic break confirmed at $${breakLinePrice.toFixed(2)}`,
          `Enter short on pullback into Trend Node ($${priceLow.toFixed(2)} – $${priceHigh.toFixed(2)})`
        ],
        referenceLine: {
          startIndex: p1.index,
          startPrice: p1.price,
          endIndex: breakIdx + 2,
          endPrice: round2(p1.price + slope * (breakIdx + 2 - p1.index)),
          label: 'Uptrend Line',
          style: 'solid'
        },
        markers: [
          {
            index: breakIdx,
            price: breakLinePrice,
            label: 'TL Break',
            kind: 'break'
          },
          ...(retestIdx !== -1
            ? [
                {
                  index: retestIdx,
                  price: entryPrice,
                  label: 'Node Retest',
                  kind: 'pullback' as const
                }
              ]
            : [])
        ]
      });
      break;
    }
    if (zones.length >= 2) break;
  }

  return zones.slice(-2);
}

/**
 * Deduplicates overlapping zones of the same strategy by keeping the most recent clean ones.
 */
function dedupeZonesByPrice(zones: StrategyZone[], maxCount: number): StrategyZone[] {
  const sorted = [...zones].sort((a, b) => b.startIndex - a.startIndex);
  const kept: StrategyZone[] = [];

  for (const z of sorted) {
    const overlaps = kept.some(
      (k) =>
        Math.abs(k.midPrice - z.midPrice) <
        Math.max(k.priceHigh - k.priceLow, z.priceHigh - z.priceLow) * 0.85
    );
    if (!overlaps) {
      kept.push(z);
    }
    if (kept.length >= maxCount) break;
  }

  return kept.sort((a, b) => a.startIndex - b.startIndex);
}

/**
 * Runs the complete 6-strategy Book Engine on the requested timeframe slice.
 */
export function runStrategyAnalysis(
  candles: Candle[],
  timeframe: Timeframe,
  d1Candles: Candle[],
  w1Candles: Candle[]
): StrategyAnalysis {
  const { bias, note } = evaluateTrendBias(candles);
  const { keyLevels, levelZones } = detectKeyLevels(candles, timeframe, d1Candles, w1Candles);
  const rtpZones = detectRTPZones(candles, timeframe);
  const lpZones = detectLiquidityPools(candles, timeframe);
  const grbrkZones = detectGRBRK(candles, timeframe);
  const kinkZones = detectKinkCandles(candles, timeframe);
  const trendZones = detectTrendNodes(candles, timeframe);

  const zones = [
    ...levelZones,
    ...rtpZones,
    ...lpZones,
    ...grbrkZones,
    ...kinkZones,
    ...trendZones
  ];

  return {
    timeframe,
    zones,
    keyLevels,
    trendBias: bias,
    summary: note
  };
}

/**
 * Computes the Multi-Timeframe Context Matrix across W1, D1, H4, H1, M15.
 */
export function buildMultiTimeframeContext(
  candlesByTf: Record<Timeframe, Candle[]>
): TimeframeBias[] {
  const tfs: Timeframe[] = ['W1', 'D1', 'H4', 'H1', 'M15'];
  return tfs.map((tf) => {
    const analysis = runStrategyAnalysis(
      candlesByTf[tf],
      tf,
      candlesByTf.D1,
      candlesByTf.W1
    );
    return {
      timeframe: tf,
      bias: analysis.trendBias,
      structureNote: analysis.summary,
      activeCount: analysis.zones.filter((z) => z.type !== 'HL_LEVEL').length
    };
  });
}
