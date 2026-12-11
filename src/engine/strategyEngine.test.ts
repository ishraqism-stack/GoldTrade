import test from 'node:test';
import assert from 'node:assert/strict';
import { getXauUsdDataset, aggregateCandles } from './xauusdData';
import {
  runStrategyAnalysis,
  buildMultiTimeframeContext,
  computeATR
} from './strategyEngine';
import {
  computeChartLayout,
  indexToX,
  xToIndex,
  priceToY,
  yToPrice,
  computePriceTicks,
  calculateMeasureStats
} from './chartMath';
import {
  applyLiveTickToCandles,
  applySpotBasisOffset,
  buildLiveH4FromH1,
  parseBinanceKlines,
  parseSwissquoteXauUsd,
  parseYahooChartCandles
} from './liveMarketParser';

test('XAUUSD multi-timeframe dataset maintains OHLCV invariants and coherent aggregation', () => {
  const ds = getXauUsdDataset();
  assert.equal(ds.symbol, 'XAUUSD');

  for (const tf of ['M15', 'H1', 'H4', 'D1', 'W1'] as const) {
    const candles = ds.candlesByTf[tf];
    assert.ok(candles.length >= 50, `${tf} should have at least 50 candles, got ${candles.length}`);
    for (let i = 0; i < candles.length; i++) {
      const c = candles[i];
      assert.ok(c.high >= Math.max(c.open, c.close), `${tf}[${i}] high >= open,close`);
      assert.ok(c.low <= Math.min(c.open, c.close), `${tf}[${i}] low <= open,close`);
      assert.ok(c.volume > 0, `${tf}[${i}] volume > 0`);
      if (i > 0) {
        assert.ok(c.time > candles[i - 1].time, `${tf}[${i}] strictly increasing timestamps`);
      }
    }
  }

  // Aggregation consistency check: aggregating M15 into H1 matches H1 OHLCV
  const reAggH1 = aggregateCandles(ds.candlesByTf.M15, 3600);
  const lastReAgg = reAggH1[reAggH1.length - 1];
  const lastH1 = ds.candlesByTf.H1[ds.candlesByTf.H1.length - 1];
  assert.equal(lastReAgg.time, lastH1.time);
  assert.equal(lastReAgg.close, lastH1.close);
});

test('Strategy engine detects all 6 PDF book strategy categories on XAUUSD', () => {
  const ds = getXauUsdDataset();
  const h4 = runStrategyAnalysis(
    ds.candlesByTf.H4,
    'H4',
    ds.candlesByTf.D1,
    ds.candlesByTf.W1
  );
  const h1 = runStrategyAnalysis(
    ds.candlesByTf.H1,
    'H1',
    ds.candlesByTf.D1,
    ds.candlesByTf.W1
  );

  // Key levels (PWH, PWL, PDH, PDL) must all be present on H4 and H1
  assert.equal(h4.keyLevels.length, 4, 'H4 should expose PWH, PWL, PDH, PDL');
  const levelIds = new Set(h4.keyLevels.map((k) => k.id));
  assert.ok(levelIds.has('PWH') && levelIds.has('PWL') && levelIds.has('PDH') && levelIds.has('PDL'));

  // Combined H4 + H1 must discover every single book strategy type
  const combinedTypes = new Set([
    ...h4.zones.map((z) => z.type),
    ...h1.zones.map((z) => z.type)
  ]);
  for (const required of ['RTP', 'LP', 'GRBRK', 'KINK', 'HL_LEVEL', 'TREND_NODE'] as const) {
    assert.ok(
      combinedTypes.has(required),
      `Expected strategy ${required} to be detected across H4/H1 XAUUSD data`
    );
  }

  // Every zone must have valid priceHigh >= priceLow and valid trade plan numbers
  for (const z of [...h4.zones, ...h1.zones]) {
    assert.ok(z.priceHigh >= z.priceLow, `Zone ${z.id} priceHigh >= priceLow`);
    assert.ok(Number.isFinite(z.entryPrice) && Number.isFinite(z.stopLoss));
    assert.ok(z.riskReward > 0, `Zone ${z.id} riskReward > 0`);
    if (z.direction === 'bullish') {
      assert.ok(z.target1 > z.entryPrice && z.stopLoss < z.entryPrice, `Bullish zone ${z.id} geometry`);
    } else {
      assert.ok(z.target1 < z.entryPrice && z.stopLoss > z.entryPrice, `Bearish zone ${z.id} geometry`);
    }
  }
});

test('Multi-timeframe context matrix covers all 5 timeframes', () => {
  const ds = getXauUsdDataset();
  const matrix = buildMultiTimeframeContext(ds.candlesByTf);
  assert.equal(matrix.length, 5);
  assert.deepEqual(
    matrix.map((m) => m.timeframe),
    ['W1', 'D1', 'H4', 'H1', 'M15']
  );
  const atr = computeATR(ds.candlesByTf.H4);
  assert.equal(atr.length, ds.candlesByTf.H4.length);
  assert.ok(atr[atr.length - 1] > 0);
});

test('Chart coordinate transforms round-trip cleanly and measure pips accurately', () => {
  const layout = computeChartLayout(1200, 760);
  const viewport = {
    rightOffsetIndex: 140,
    barSpacing: 11,
    manualPriceMin: null,
    manualPriceMax: null
  };

  const x = indexToX(120, viewport, layout);
  const backIdx = xToIndex(x, viewport, layout);
  assert.ok(Math.abs(backIdx - 120) < 1e-6);

  const y = priceToY(2712.5, 2650, 2760, layout);
  const backPrice = yToPrice(y, 2650, 2760, layout);
  assert.ok(Math.abs(backPrice - 2712.5) < 1e-6);

  const ticks = computePriceTicks(2650, 2760, 8);
  assert.ok(ticks.length >= 4 && ticks.length <= 16);

  // Gold $12.50 move = 125 pips
  const stats = calculateMeasureStats(100, 2700.0, 114, 2712.5);
  assert.equal(stats.priceDelta, 12.5);
  assert.equal(stats.pips, 125);
  assert.equal(stats.bars, 14);
});

test('Live market parsers validate Swissquote XAU/USD quotes, Yahoo/Binance OHLCV, basis shift, and ticks', () => {
  const quote = parseSwissquoteXauUsd([
    {
      ts: 1796928795975,
      spreadProfilePrices: [
        { spreadProfile: 'standard', bid: 3718.9, ask: 3720.1 },
        { spreadProfile: 'premium', bid: 3719.38, ask: 3720.04 }
      ]
    }
  ]);
  assert.ok(quote);
  assert.equal(quote.bid, 3719.38);
  assert.equal(quote.ask, 3720.04);
  assert.equal(quote.mid, 3719.71);
  assert.equal(quote.spread, 0.66);

  const yahooCandles = parseYahooChartCandles({
    chart: {
      result: [
        {
          timestamp: [1796900400, 1796904000, 1796907600],
          indicators: {
            quote: [
              {
                open: [3740.0, null, 3742.0],
                high: [3746.5, null, 3748.0],
                low: [3738.2, null, 3740.5],
                close: [3742.0, null, 3745.0],
                volume: [1200, null, 980]
              }
            ]
          }
        }
      ]
    }
  });
  assert.equal(yahooCandles.length, 2);
  assert.equal(yahooCandles[1].close, 3745.0);

  const spotAligned = applySpotBasisOffset(yahooCandles, 25.29);
  assert.equal(spotAligned[1].close, 3719.71);

  const ticked = applyLiveTickToCandles(spotAligned, 3724.5, 1796908000, 'H1');
  assert.equal(ticked[ticked.length - 1].close, 3724.5);
  assert.equal(ticked[ticked.length - 1].high, 3724.5);

  const binanceCandles = parseBinanceKlines([
    [1796911200000, '3715.10', '3722.40', '3712.00', '3719.80', '145.2']
  ]);
  assert.equal(binanceCandles.length, 1);
  assert.equal(binanceCandles[0].close, 3719.8);

  const h4 = buildLiveH4FromH1(spotAligned);
  assert.ok(h4.length >= 1);
  assert.equal(h4[h4.length - 1].close, spotAligned[spotAligned.length - 1].close);
});
