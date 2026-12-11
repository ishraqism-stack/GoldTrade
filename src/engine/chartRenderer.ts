import {
  calculateMeasureStats,
  computeChartLayout,
  computePriceTicks,
  computeVisiblePriceRange,
  formatCrosshairTime,
  formatTimeAxisLabel,
  getVisibleIndexRange,
  indexToX,
  priceToY,
  type ChartLayout
} from './chartMath';
import {
  STRATEGY_META,
  type Candle,
  type ChartViewport,
  type StrategyType,
  type StrategyZone,
  type Timeframe,
  type UserDrawing
} from './types';

export interface ActiveMeasure {
  startIndex: number;
  startPrice: number;
  endIndex: number;
  endPrice: number;
}

export interface CrosshairState {
  x: number;
  y: number;
  index: number;
  price: number;
}

export interface RenderChartParams {
  ctx: CanvasRenderingContext2D;
  width: number;
  height: number;
  dpr: number;
  candles: Candle[];
  timeframe: Timeframe;
  viewport: ChartViewport;
  zones: StrategyZone[];
  visibleStrategies: Record<StrategyType, boolean>;
  selectedZoneId: string | null;
  hoveredZoneId: string | null;
  crosshair: CrosshairState | null;
  userDrawings: UserDrawing[];
  draftDrawing: Omit<UserDrawing, 'id'> | null;
  activeMeasure: ActiveMeasure | null;
  showLabels: boolean;
}

export interface RenderResult {
  layout: ChartLayout;
  priceMin: number;
  priceMax: number;
}

function snap(v: number): number {
  return Math.floor(v) + 0.5;
}

export function renderTradingChart(params: RenderChartParams): RenderResult {
  const {
    ctx,
    width,
    height,
    dpr,
    candles,
    timeframe,
    viewport,
    zones,
    visibleStrategies,
    selectedZoneId,
    hoveredZoneId,
    crosshair,
    userDrawings,
    draftDrawing,
    activeMeasure,
    showLabels
  } = params;

  const layout = computeChartLayout(width, height);
  const activeZones = zones.filter((z) => visibleStrategies[z.type]);

  // Include key level prices in range calculation if HL_LEVEL is visible
  const keyPrices = activeZones
    .filter((z) => z.type === 'HL_LEVEL')
    .map((z) => z.midPrice);
  const { min: priceMin, max: priceMax } = computeVisiblePriceRange(
    candles,
    viewport,
    layout,
    keyPrices
  );

  ctx.save();
  ctx.scale(dpr, dpr);

  // 1. Background canvas
  ctx.fillStyle = '#0B0E14';
  ctx.fillRect(0, 0, width, height);

  // 2. Grid lines inside plot region
  const priceTicks = computePriceTicks(priceMin, priceMax, Math.max(5, Math.floor(layout.plotHeight / 78)));
  const { startIdx, endIdx } = getVisibleIndexRange(candles.length, viewport, layout);

  ctx.save();
  ctx.beginPath();
  ctx.rect(layout.plotLeft, layout.plotTop, layout.plotWidth, layout.plotHeight);
  ctx.clip();

  // Horizontal price gridlines
  ctx.strokeStyle = '#141A24';
  ctx.lineWidth = 1;
  for (const tick of priceTicks) {
    const y = snap(priceToY(tick, priceMin, priceMax, layout));
    ctx.beginPath();
    ctx.moveTo(layout.plotLeft, y);
    ctx.lineTo(layout.plotLeft + layout.plotWidth, y);
    ctx.stroke();
  }

  // Vertical time gridlines
  const minLabelGapPx = 110;
  const barStep = Math.max(1, Math.ceil(minLabelGapPx / Math.max(2, viewport.barSpacing)));
  const firstGridBar = Math.floor(startIdx / barStep) * barStep;
  const timeTicks: Array<{ x: number; label: string }> = [];

  for (let i = Math.max(0, firstGridBar); i <= endIdx; i += barStep) {
    const c = candles[i];
    if (!c) continue;
    const x = snap(indexToX(i, viewport, layout));
    if (x < layout.plotLeft || x > layout.plotLeft + layout.plotWidth) continue;

    ctx.beginPath();
    ctx.moveTo(x, layout.plotTop);
    ctx.lineTo(x, layout.plotTop + layout.plotHeight);
    ctx.stroke();

    timeTicks.push({ x, label: formatTimeAxisLabel(c.time, timeframe) });
  }

  // 3. Subtle Volume Histogram at bottom 11% of plot
  let maxVol = 1;
  for (let i = startIdx; i <= endIdx; i++) {
    if (candles[i] && candles[i].volume > maxVol) maxVol = candles[i].volume;
  }
  const volMaxHeight = layout.plotHeight * 0.11;
  const bodyW = Math.max(1, Math.min(22, Math.floor(viewport.barSpacing * 0.68)));
  for (let i = startIdx; i <= endIdx; i++) {
    const c = candles[i];
    if (!c) continue;
    const x = indexToX(i, viewport, layout);
    const h = (c.volume / maxVol) * volMaxHeight;
    ctx.fillStyle = c.close >= c.open ? 'rgba(16, 185, 129, 0.15)' : 'rgba(239, 68, 68, 0.14)';
    ctx.fillRect(Math.round(x - bodyW / 2), layout.plotHeight - h, bodyW, h);
  }

  // 4. Strategy Zone Boxes (drawn under candlesticks so candles remain sharp)
  const boxZones = activeZones.filter((z) => z.type !== 'HL_LEVEL');
  const hlZones = activeZones.filter((z) => z.type === 'HL_LEVEL');
  const hasSelection = selectedZoneId !== null && activeZones.some((z) => z.id === selectedZoneId);

  // Queue of zone labels drawn AFTER candlesticks so labels are never occluded by candle bodies
  const deferredBoxLabels: Array<{
    text: string;
    x: number;
    yTop: number;
    yBot: number;
    textColor: string;
    bgColor: string;
    borderColor: string;
    priority: boolean;
  }> = [];

  for (const z of boxZones) {
    const meta = STRATEGY_META[z.type];
    const isSelected = z.id === selectedZoneId;
    const isHovered = z.id === hoveredZoneId;
    const dimmed = hasSelection && !isSelected && !isHovered;

    const rawX1 = indexToX(z.startIndex, viewport, layout);
    const rawX2 = z.extendRight
      ? layout.plotLeft + layout.plotWidth
      : indexToX(Math.min(candles.length - 1, z.endIndex), viewport, layout);

    // Skip if completely off-screen horizontally
    if (rawX2 < layout.plotLeft - 40 || rawX1 > layout.plotLeft + layout.plotWidth + 40) {
      continue;
    }

    const x1 = Math.max(layout.plotLeft, rawX1);
    const x2 = Math.min(layout.plotLeft + layout.plotWidth, Math.max(rawX1 + 14, rawX2));
    const yTop = priceToY(z.priceHigh, priceMin, priceMax, layout);
    const yBot = priceToY(z.priceLow, priceMin, priceMax, layout);
    const boxH = Math.max(4, yBot - yTop);

    ctx.save();
    if (dimmed) ctx.globalAlpha = 0.36;

    // Zone fill
    ctx.fillStyle = isSelected
      ? meta.fillRgba.replace(/0\.\d+\)/, '0.24)')
      : isHovered
        ? meta.fillRgba.replace(/0\.\d+\)/, '0.20)')
        : meta.fillRgba;
    ctx.fillRect(x1, yTop, x2 - x1, boxH);

    // Top & bottom crisp zone borders + left origin bar
    ctx.strokeStyle = isSelected ? meta.color : meta.borderRgba;
    ctx.lineWidth = isSelected ? 1.5 : 1;
    ctx.strokeRect(snap(x1), snap(yTop), Math.max(1, Math.round(x2 - x1)), Math.max(2, Math.round(boxH)));

    // Subtle 50% equilibrium midline for LP and RTP zones
    if (z.type === 'LP' || z.type === 'RTP') {
      const midY = snap(priceToY(z.midPrice, priceMin, priceMax, layout));
      ctx.save();
      ctx.setLineDash([3, 3]);
      ctx.strokeStyle = meta.borderRgba;
      ctx.globalAlpha = isSelected ? 0.85 : dimmed ? 0.25 : 0.45;
      ctx.beginPath();
      ctx.moveTo(x1, midY);
      ctx.lineTo(x2, midY);
      ctx.stroke();
      ctx.restore();
    }

    // Secondary Floating Node / Leg RTP dashed guide (skip tag if identical to selected Entry price)
    const showMidNodeTag =
      z.midNodePrice !== undefined &&
      (isSelected || isHovered) &&
      (!isSelected || Math.abs(z.midNodePrice - z.entryPrice) > 0.2);

    if (showMidNodeTag && z.midNodePrice !== undefined) {
      const fnY = snap(priceToY(z.midNodePrice, priceMin, priceMax, layout));
      ctx.save();
      ctx.setLineDash([5, 4]);
      ctx.strokeStyle = meta.textHex;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(x1, fnY);
      ctx.lineTo(x2, fnY);
      ctx.stroke();
      ctx.restore();

      if (z.midNodeLabel) {
        deferredBoxLabels.push({
          text: `${z.midNodeLabel} ${z.midNodePrice.toFixed(2)}`,
          x: Math.max(layout.plotLeft + 6, Math.min(x1 + 6, layout.plotWidth - 190)),
          yTop: fnY,
          yBot: fnY,
          textColor: meta.textHex,
          bgColor: 'rgba(11, 14, 20, 0.92)',
          borderColor: meta.borderRgba,
          priority: true
        });
      }
    }

    // Associated Reference Line (Trendline for Trend Node, Liquidity ray for LP, Broken level for GRBRK)
    if (z.referenceLine) {
      const rl = z.referenceLine;
      const rx1 = indexToX(rl.startIndex, viewport, layout);
      const ry1 = priceToY(rl.startPrice, priceMin, priceMax, layout);
      const rx2 = indexToX(rl.endIndex, viewport, layout);
      const ry2 = priceToY(rl.endPrice, priceMin, priceMax, layout);

      ctx.save();
      if (rl.style === 'dashed') ctx.setLineDash([5, 4]);
      else if (rl.style === 'dotted') ctx.setLineDash([2, 3]);
      ctx.strokeStyle = isSelected ? meta.color : meta.borderRgba;
      ctx.lineWidth = z.type === 'TREND_NODE' ? (isSelected ? 2 : 1.5) : 1.25;
      ctx.beginPath();
      ctx.moveTo(rx1, ry1);
      ctx.lineTo(rx2, ry2);
      ctx.stroke();

      // Anchor dots for Trend Node dynamic trendline
      if (z.type === 'TREND_NODE') {
        ctx.setLineDash([]);
        ctx.fillStyle = meta.color;
        ctx.beginPath();
        ctx.arc(rx1, ry1, 3, 0, Math.PI * 2);
        ctx.fill();
        ctx.beginPath();
        ctx.arc(rx2, ry2, 3, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    }

    ctx.restore();

    // Queue compact zone tag for post-candle crisp rendering
    if (showLabels && x2 - x1 >= 24 && (!hasSelection || isSelected || isHovered)) {
      deferredBoxLabels.push({
        text: `${z.shortLabel} ${z.direction === 'bullish' ? '▲' : '▼'}`,
        x: Math.max(layout.plotLeft + 4, Math.min(x1 + 4, layout.plotLeft + layout.plotWidth - 140)),
        yTop,
        yBot,
        textColor: isSelected ? '#FFFFFF' : meta.textHex,
        bgColor: isSelected ? meta.color : 'rgba(11, 14, 20, 0.88)',
        borderColor: meta.borderRgba,
        priority: isSelected || isHovered
      });
    }
  }

  // 5. Key Horizontal Levels (PWH / PWL / PDH / PDL) with vertical anti-collision on right tags
  const hlRightTags: Array<{ y: number; text: string; color: string; isWeekly: boolean; isSelected: boolean }> = [];
  for (const z of hlZones) {
    const y = snap(priceToY(z.midPrice, priceMin, priceMax, layout));
    if (y < layout.plotTop - 10 || y > layout.plotTop + layout.plotHeight + 10) continue;

    const x1 = Math.max(layout.plotLeft, indexToX(z.startIndex, viewport, layout));
    const isWeekly = z.subType === 'PWH' || z.subType === 'PWL';
    const isSelected = z.id === selectedZoneId;
    const isHovered = z.id === hoveredZoneId;
    const dimmed = hasSelection && !isSelected && !isHovered;
    const lineColor = isWeekly ? '#E2E8F0' : '#94A3B8';

    ctx.save();
    if (!isWeekly) ctx.setLineDash([6, 4]);
    else ctx.setLineDash([10, 4]);
    ctx.strokeStyle = isSelected || isHovered ? '#F8FAFC' : lineColor;
    ctx.globalAlpha = isSelected || isHovered ? 0.95 : dimmed ? 0.25 : isWeekly ? 0.72 : 0.52;
    ctx.lineWidth = isSelected ? 1.5 : 1;
    ctx.beginPath();
    ctx.moveTo(x1, y);
    ctx.lineTo(layout.plotLeft + layout.plotWidth, y);
    ctx.stroke();
    ctx.restore();

    if (!dimmed || isSelected) {
      hlRightTags.push({
        y,
        text: `${z.shortLabel} ${z.midPrice.toFixed(2)}`,
        color: isWeekly ? '#F8FAFC' : '#CBD5E1',
        isWeekly,
        isSelected
      });
    }
  }

  // 6. Selected Zone Risk/Reward Trade Plan Overlay (Entry, SL, R1, R2)
  const selectedZone = activeZones.find((z) => z.id === selectedZoneId);
  const deferredPlanRays: Array<{ y: number; color: string; text: string }> = [];
  if (selectedZone) {
    const planStartX = Math.max(
      layout.plotLeft + 24,
      indexToX(Math.min(candles.length - 1, selectedZone.startIndex), viewport, layout)
    );
    const planEndX = layout.plotLeft + layout.plotWidth - 6;

    const entryY = priceToY(selectedZone.entryPrice, priceMin, priceMax, layout);
    const slY = priceToY(selectedZone.stopLoss, priceMin, priceMax, layout);
    const t1Y = priceToY(selectedZone.target1, priceMin, priceMax, layout);
    const t2Y = priceToY(selectedZone.target2, priceMin, priceMax, layout);

    // Subtle risk band (Entry -> SL)
    ctx.fillStyle = 'rgba(239, 68, 68, 0.09)';
    ctx.fillRect(planStartX, Math.min(entryY, slY), planEndX - planStartX, Math.abs(slY - entryY));

    // Subtle reward band (Entry -> Target 2)
    ctx.fillStyle = 'rgba(16, 185, 129, 0.08)';
    ctx.fillRect(planStartX, Math.min(entryY, t2Y), planEndX - planStartX, Math.abs(t2Y - entryY));

    const drawPlanLine = (y: number, color: string, text: string, dashed: boolean) => {
      if (y < layout.plotTop || y > layout.plotTop + layout.plotHeight) return;
      ctx.save();
      if (dashed) ctx.setLineDash([4, 4]);
      ctx.strokeStyle = color;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(planStartX, snap(y));
      ctx.lineTo(planEndX, snap(y));
      ctx.stroke();
      ctx.restore();
      deferredPlanRays.push({ y, color, text });
    };

    drawPlanLine(slY, '#F87171', `SL ${selectedZone.stopLoss.toFixed(2)}`, true);
    drawPlanLine(entryY, '#60A5FA', `Entry ${selectedZone.entryPrice.toFixed(2)}`, false);
    drawPlanLine(t1Y, '#34D399', `R1 ${selectedZone.target1.toFixed(2)}`, true);
    drawPlanLine(t2Y, '#10B981', `R2 ${selectedZone.target2.toFixed(2)}`, false);
  }

  // 7. Candlesticks (crisp institutional rendering)
  for (let i = startIdx; i <= endIdx; i++) {
    const c = candles[i];
    if (!c) continue;
    const x = indexToX(i, viewport, layout);
    if (x < layout.plotLeft - 20 || x > layout.plotLeft + layout.plotWidth + 20) continue;

    const isBull = c.close >= c.open;
    const color = isBull ? '#10B981' : '#EF4444';

    const yHigh = priceToY(c.high, priceMin, priceMax, layout);
    const yLow = priceToY(c.low, priceMin, priceMax, layout);
    const yOpen = priceToY(c.open, priceMin, priceMax, layout);
    const yClose = priceToY(c.close, priceMin, priceMax, layout);

    // Wick
    ctx.strokeStyle = color;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(snap(x), Math.round(yHigh));
    ctx.lineTo(snap(x), Math.round(yLow));
    ctx.stroke();

    // Body
    const top = Math.min(yOpen, yClose);
    const bh = Math.max(1.5, Math.abs(yClose - yOpen));
    ctx.fillStyle = color;
    ctx.fillRect(Math.round(x - bodyW / 2), Math.round(top), bodyW, Math.round(bh));
  }

  // 8. Post-Candle Crisp Label Pass (anti-collided so tags never sit behind candles or overlap)
  const placedLabels: Array<{ x: number; y: number; w: number; h: number }> = [];

  // 8a. Right-aligned Trade Plan tags & PWH/PWL/PDH/PDL tags
  const rightSideTags: Array<{
    y: number;
    text: string;
    textColor: string;
    bgColor: string;
    borderColor: string;
  }> = [
    ...deferredPlanRays.map((p) => ({
      y: p.y,
      text: p.text,
      textColor: p.color,
      bgColor: 'rgba(11, 14, 20, 0.96)',
      borderColor: p.color
    })),
    ...hlRightTags
      .filter((t) => showLabels || t.isSelected)
      .map((t) => ({
        y: t.y,
        text: t.text,
        textColor: t.color,
        bgColor: t.isSelected ? '#1E293B' : 'rgba(11, 14, 20, 0.88)',
        borderColor: t.isWeekly ? 'rgba(226, 232, 240, 0.55)' : 'rgba(148, 163, 184, 0.35)'
      }))
  ];

  rightSideTags.sort((a, b) => a.y - b.y);
  let lastRightBottom = 34;
  for (const tag of rightSideTags) {
    ctx.font = '600 10px "Plus Jakarta Sans", sans-serif';
    const tw = ctx.measureText(tag.text).width + 10;
    const th = 16;
    const ty = Math.max(lastRightBottom + 3, tag.y - th / 2);
    if (ty + th < layout.plotHeight - 10) {
      const tx = layout.plotLeft + layout.plotWidth - tw - 6;
      drawTag(ctx, tag.text, tx, ty, tag.textColor, tag.bgColor, tag.borderColor);
      placedLabels.push({ x: tx, y: ty, w: tw, h: th });
      lastRightBottom = ty + th;
    }
  }

  // 8b. Strategy Zone box tags (priority labels first)
  deferredBoxLabels.sort((a, b) => Number(b.priority) - Number(a.priority));
  for (const lbl of deferredBoxLabels) {
    ctx.font = '600 10px "Plus Jakarta Sans", sans-serif';
    const tw = ctx.measureText(lbl.text).width + 10;
    const th = 16;
    const tx = lbl.x;
    let ty = lbl.yTop - th - 2;
    if (ty < 36) ty = lbl.yBot + 2;

    const collides = (cy: number) =>
      placedLabels.some(
        (p) => tx < p.x + p.w + 4 && tx + tw + 4 > p.x && cy < p.y + p.h + 3 && cy + th + 3 > p.y
      );

    if (collides(ty)) {
      const altY = lbl.yBot + 3;
      if (!collides(altY) && altY + th < layout.plotHeight - 10) {
        ty = altY;
      } else if (!lbl.priority) {
        continue;
      }
    }

    drawTag(ctx, lbl.text, tx, ty, lbl.textColor, lbl.bgColor, lbl.borderColor);
    placedLabels.push({ x: tx, y: ty, w: tw, h: th });
  }

  // 8c. Event markers for selected/hovered zones (and high-signal sweeps/breaks)
  for (const z of activeZones) {
    if (!z.markers || z.markers.length === 0) continue;
    const isFocus = z.id === selectedZoneId || z.id === hoveredZoneId;
    if (!isFocus && (hasSelection || viewport.barSpacing < 8)) continue;

    const meta = STRATEGY_META[z.type];
    for (const mk of z.markers) {
      if (mk.index < startIdx - 1 || mk.index > endIdx + 1) continue;
      if (!isFocus && mk.kind !== 'sweep' && mk.kind !== 'break') continue;

      const mx = indexToX(mk.index, viewport, layout);
      const my = priceToY(mk.price, priceMin, priceMax, layout);

      ctx.save();
      ctx.fillStyle = meta.color;
      ctx.strokeStyle = '#0B0E14';
      ctx.lineWidth = 1.25;
      ctx.beginPath();
      ctx.moveTo(mx, my - 4.5);
      ctx.lineTo(mx + 4.5, my);
      ctx.lineTo(mx, my + 4.5);
      ctx.lineTo(mx - 4.5, my);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.restore();

      if (isFocus) {
        ctx.font = '600 10px "Plus Jakarta Sans", sans-serif';
        const tw = ctx.measureText(mk.label).width + 10;
        const th = 16;
        const tx = Math.max(layout.plotLeft + 4, Math.min(mx - tw / 2, layout.plotWidth - tw - 110));
        // Place sweep below low wick / above high wick to avoid colliding with confirmation label
        let ty = mk.kind === 'sweep' && z.direction === 'bullish' ? my + 9 : my - 24;
        if (placedLabels.some((p) => tx < p.x + p.w + 4 && tx + tw + 4 > p.x && ty < p.y + p.h + 3 && ty + th + 3 > p.y)) {
          ty = my + 9;
        }
        drawTag(ctx, mk.label, tx, ty, '#F8FAFC', 'rgba(15, 23, 42, 0.94)', meta.color);
        placedLabels.push({ x: tx, y: ty, w: tw, h: th });
      }
    }
  }

  // 9. User Drawings & Draft Drawing
  const allDrawings: Array<Omit<UserDrawing, 'id'> & { isDraft?: boolean }> = [
    ...userDrawings.filter((d) => d.timeframe === timeframe),
    ...(draftDrawing ? [{ ...draftDrawing, isDraft: true }] : [])
  ];
  for (const d of allDrawings) {
    const x1 = indexToX(d.startIndex, viewport, layout);
    const y1 = priceToY(d.startPrice, priceMin, priceMax, layout);
    const x2 = indexToX(d.endIndex, viewport, layout);
    const y2 = priceToY(d.endPrice, priceMin, priceMax, layout);

    ctx.save();
    if (d.tool === 'trendline') {
      ctx.strokeStyle = d.isDraft ? '#93C5FD' : '#38BDF8';
      ctx.lineWidth = 1.75;
      if (d.isDraft) ctx.setLineDash([4, 3]);
      ctx.beginPath();
      ctx.moveTo(x1, y1);
      ctx.lineTo(x2, y2);
      ctx.stroke();

      ctx.setLineDash([]);
      ctx.fillStyle = '#38BDF8';
      ctx.beginPath();
      ctx.arc(x1, y1, 3, 0, Math.PI * 2);
      ctx.fill();
      ctx.beginPath();
      ctx.arc(x2, y2, 3, 0, Math.PI * 2);
      ctx.fill();
    } else {
      const rx = Math.min(x1, x2);
      const ry = Math.min(y1, y2);
      const rw = Math.max(4, Math.abs(x2 - x1));
      const rh = Math.max(4, Math.abs(y2 - y1));
      ctx.fillStyle = 'rgba(56, 189, 248, 0.14)';
      ctx.strokeStyle = '#38BDF8';
      ctx.lineWidth = 1.25;
      if (d.isDraft) ctx.setLineDash([4, 3]);
      ctx.fillRect(rx, ry, rw, rh);
      ctx.strokeRect(snap(rx), snap(ry), Math.round(rw), Math.round(rh));
    }
    ctx.restore();
  }

  // 10. Interactive Measure Overlay
  if (activeMeasure) {
    const mx1 = indexToX(activeMeasure.startIndex, viewport, layout);
    const my1 = priceToY(activeMeasure.startPrice, priceMin, priceMax, layout);
    const mx2 = indexToX(activeMeasure.endIndex, viewport, layout);
    const my2 = priceToY(activeMeasure.endPrice, priceMin, priceMax, layout);
    const stats = calculateMeasureStats(
      activeMeasure.startIndex,
      activeMeasure.startPrice,
      activeMeasure.endIndex,
      activeMeasure.endPrice
    );
    const isUp = stats.priceDelta >= 0;
    const fill = isUp ? 'rgba(16, 185, 129, 0.14)' : 'rgba(239, 68, 68, 0.14)';
    const stroke = isUp ? '#10B981' : '#EF4444';

    const rx = Math.min(mx1, mx2);
    const ry = Math.min(my1, my2);
    const rw = Math.abs(mx2 - mx1);
    const rh = Math.abs(my2 - my1);
    ctx.fillStyle = fill;
    ctx.strokeStyle = stroke;
    ctx.lineWidth = 1;
    ctx.fillRect(rx, ry, rw, rh);
    ctx.strokeRect(snap(rx), snap(ry), Math.round(rw), Math.round(rh));

    const sign = stats.priceDelta >= 0 ? '+' : '';
    const line1 = `${sign}$${stats.priceDelta.toFixed(2)} (${sign}${stats.percentDelta.toFixed(2)}%)`;
    const line2 = `${sign}${stats.pips.toFixed(0)} pips · ${stats.bars} bars`;
    ctx.font = '500 11px "JetBrains Mono", monospace';
    const boxW = Math.max(ctx.measureText(line1).width, ctx.measureText(line2).width) + 18;
    const boxH = 38;
    const bx = Math.min(layout.plotWidth - boxW - 8, Math.max(8, (mx1 + mx2) / 2 - boxW / 2));
    const by = Math.max(36, Math.min(layout.plotHeight - boxH - 8, isUp ? ry - boxH - 8 : ry + rh + 8));

    ctx.fillStyle = 'rgba(15, 23, 42, 0.96)';
    ctx.strokeStyle = stroke;
    ctx.fillRect(bx, by, boxW, boxH);
    ctx.strokeRect(snap(bx), snap(by), boxW, boxH);
    ctx.fillStyle = '#F8FAFC';
    ctx.fillText(line1, bx + 9, by + 15);
    ctx.fillStyle = '#94A3B8';
    ctx.fillText(line2, bx + 9, by + 30);
  }

  // 11. Current Last Price horizontal dashed line
  const lastCandle = candles[candles.length - 1];
  const lastPriceY = lastCandle ? priceToY(lastCandle.close, priceMin, priceMax, layout) : null;
  if (lastCandle && lastPriceY !== null && lastPriceY >= 0 && lastPriceY <= layout.plotHeight) {
    const lastColor = lastCandle.close >= lastCandle.open ? '#10B981' : '#EF4444';
    ctx.save();
    ctx.setLineDash([2, 3]);
    ctx.strokeStyle = lastColor;
    ctx.globalAlpha = 0.7;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(layout.plotLeft, snap(lastPriceY));
    ctx.lineTo(layout.plotLeft + layout.plotWidth, snap(lastPriceY));
    ctx.stroke();
    ctx.restore();
  }

  // 12. Crosshair lines inside plot
  if (crosshair) {
    ctx.save();
    ctx.setLineDash([4, 4]);
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.55)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(snap(crosshair.x), layout.plotTop);
    ctx.lineTo(snap(crosshair.x), layout.plotTop + layout.plotHeight);
    ctx.moveTo(layout.plotLeft, snap(crosshair.y));
    ctx.lineTo(layout.plotLeft + layout.plotWidth, snap(crosshair.y));
    ctx.stroke();
    ctx.restore();
  }

  ctx.restore(); // End plot clip

  // 13. Right Price Axis panel
  const axisX = layout.plotLeft + layout.plotWidth;
  ctx.fillStyle = '#0D1119';
  ctx.fillRect(axisX, 0, layout.priceAxisWidth, height);

  // Bottom Time Axis panel
  const axisY = layout.plotTop + layout.plotHeight;
  ctx.fillStyle = '#0D1119';
  ctx.fillRect(0, axisY, width, layout.timeAxisHeight);

  // Axis separator borders
  ctx.strokeStyle = '#1E2736';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(snap(axisX), 0);
  ctx.lineTo(snap(axisX), height);
  ctx.moveTo(0, snap(axisY));
  ctx.lineTo(width, snap(axisY));
  ctx.stroke();

  // Price tick labels
  ctx.font = '500 11px "JetBrains Mono", monospace';
  ctx.fillStyle = '#8A98AD';
  ctx.textBaseline = 'middle';
  for (const tick of priceTicks) {
    const y = priceToY(tick, priceMin, priceMax, layout);
    if (y < 12 || y > layout.plotHeight - 12) continue;
    ctx.fillText(tick.toFixed(2), axisX + 8, y);
  }

  // Last price pill on Price Axis
  if (lastCandle && lastPriceY !== null && lastPriceY >= 8 && lastPriceY <= layout.plotHeight - 8) {
    const lastBg = lastCandle.close >= lastCandle.open ? '#10B981' : '#EF4444';
    ctx.fillStyle = lastBg;
    ctx.fillRect(axisX + 1, Math.round(lastPriceY - 10), layout.priceAxisWidth - 2, 20);
    ctx.fillStyle = '#060A0F';
    ctx.font = '600 11px "JetBrains Mono", monospace';
    ctx.fillText(lastCandle.close.toFixed(2), axisX + 7, lastPriceY + 0.5);
  }

  // Time tick labels
  ctx.font = '500 10.5px "JetBrains Mono", monospace';
  ctx.fillStyle = '#7A89A0';
  ctx.textBaseline = 'middle';
  ctx.textAlign = 'center';
  for (const tt of timeTicks) {
    if (tt.x < 32 || tt.x > layout.plotWidth - 32) continue;
    ctx.fillText(tt.label, tt.x, axisY + layout.timeAxisHeight / 2 + 0.5);
  }
  ctx.textAlign = 'left';

  // Crosshair Axis Readouts
  if (crosshair) {
    // Price axis badge
    if (crosshair.y >= 10 && crosshair.y <= layout.plotHeight - 10) {
      ctx.fillStyle = '#253044';
      ctx.fillRect(axisX + 1, Math.round(crosshair.y - 10), layout.priceAxisWidth - 2, 20);
      ctx.fillStyle = '#F8FAFC';
      ctx.font = '500 11px "JetBrains Mono", monospace';
      ctx.fillText(crosshair.price.toFixed(2), axisX + 7, crosshair.y + 0.5);
    }

    // Time axis badge
    const clampedIdx = Math.max(0, Math.min(candles.length - 1, Math.round(crosshair.index)));
    const hoveredCandle = candles[clampedIdx];
    if (hoveredCandle) {
      const timeLabel = formatCrosshairTime(hoveredCandle.time, timeframe);
      ctx.font = '500 10.5px "JetBrains Mono", monospace';
      const tw = ctx.measureText(timeLabel).width + 14;
      const tx = Math.max(2, Math.min(layout.plotWidth - tw - 2, crosshair.x - tw / 2));
      ctx.fillStyle = '#253044';
      ctx.fillRect(tx, axisY + 3, tw, layout.timeAxisHeight - 6);
      ctx.fillStyle = '#F8FAFC';
      ctx.fillText(timeLabel, tx + 7, axisY + layout.timeAxisHeight / 2 + 0.5);
    }
  }

  ctx.restore();

  return { layout, priceMin, priceMax };
}

function drawTag(
  ctx: CanvasRenderingContext2D,
  text: string,
  x: number,
  y: number,
  textColor: string,
  bgColor: string,
  borderColor: string
) {
  ctx.save();
  ctx.font = '600 10px "Plus Jakarta Sans", sans-serif';
  const tw = ctx.measureText(text).width + 10;
  const th = 16;
  ctx.fillStyle = bgColor;
  ctx.fillRect(Math.round(x), Math.round(y), Math.round(tw), th);
  ctx.strokeStyle = borderColor;
  ctx.lineWidth = 1;
  ctx.strokeRect(snap(x), snap(y), Math.round(tw), th);
  ctx.fillStyle = textColor;
  ctx.textBaseline = 'middle';
  ctx.fillText(text, Math.round(x) + 5, Math.round(y) + th / 2 + 0.5);
  ctx.restore();
}
