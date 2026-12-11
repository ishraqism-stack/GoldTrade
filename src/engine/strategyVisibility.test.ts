import test from 'node:test';
import assert from 'node:assert/strict';
import {
  STRATEGY_ORDER,
  createStrategiesState,
  toggleStrategyVisibility,
  selectSingleStrategy,
  toggleSoloStrategy,
  getVisibilitySummary,
  parseStoredVisibility,
  reconcileSelectedZoneId,
  filterVisibleZones
} from './strategyVisibility';
import type { StrategyZone } from './types';

const SAMPLE_COUNTS = {
  RTP: 5,
  LP: 3,
  GRBRK: 2,
  KINK: 4,
  HL_LEVEL: 4,
  TREND_NODE: 1
};

function makeZone(id: string, type: StrategyZone['type']): StrategyZone {
  return {
    id,
    type,
    subType: 'RTP_PIVOT',
    direction: 'bullish',
    timeframe: 'H4',
    startIndex: 10,
    endIndex: 20,
    extendRight: true,
    priceHigh: 2710,
    priceLow: 2700,
    midPrice: 2705,
    label: `${type} Zone`,
    shortLabel: type,
    status: 'active',
    approach: 'CP',
    entryPrice: 2705,
    stopLoss: 2695,
    target1: 2720,
    target2: 2735,
    riskReward: 2.0,
    rationale: 'Test zone',
    checklist: []
  };
}

test('createStrategiesState builds all-enabled or all-disabled maps', () => {
  const allOn = createStrategiesState(true);
  const allOff = createStrategiesState(false);

  for (const type of STRATEGY_ORDER) {
    assert.equal(allOn[type], true);
    assert.equal(allOff[type], false);
  }
});

test('toggleStrategyVisibility flips only the targeted strategy', () => {
  const initial = createStrategiesState(true);
  const next = toggleStrategyVisibility(initial, 'KINK');
  assert.equal(next.KINK, false);
  assert.equal(next.RTP, true);
  assert.equal(next.LP, true);

  const backOn = toggleStrategyVisibility(next, 'KINK');
  assert.equal(backOn.KINK, true);
});

test('selectSingleStrategy isolates one strategy and toggleSoloStrategy restores all on second click', () => {
  const onlyLp = selectSingleStrategy('LP');
  assert.equal(onlyLp.LP, true);
  for (const type of STRATEGY_ORDER) {
    if (type !== 'LP') assert.equal(onlyLp[type], false);
  }

  // Toggling solo on another strategy switches isolation to that strategy
  const onlyRtp = toggleSoloStrategy(onlyLp, 'RTP');
  assert.equal(onlyRtp.RTP, true);
  assert.equal(onlyRtp.LP, false);

  // Toggling solo on already-isolated strategy restores all strategies
  const restored = toggleSoloStrategy(onlyRtp, 'RTP');
  for (const type of STRATEGY_ORDER) {
    assert.equal(restored[type], true);
  }
});

test('getVisibilitySummary computes active counts, solo state, and compact label', () => {
  const allSummary = getVisibilitySummary(createStrategiesState(true), SAMPLE_COUNTS);
  assert.equal(allSummary.activeCount, 6);
  assert.equal(allSummary.allVisible, true);
  assert.equal(allSummary.noneVisible, false);
  assert.equal(allSummary.soloType, null);
  assert.equal(allSummary.visibleZoneCount, 19);
  assert.equal(allSummary.compactLabel, 'All (6)');

  const soloSummary = getVisibilitySummary(selectSingleStrategy('TREND_NODE'), SAMPLE_COUNTS);
  assert.equal(soloSummary.activeCount, 1);
  assert.equal(soloSummary.soloType, 'TREND_NODE');
  assert.equal(soloSummary.visibleZoneCount, 1);
  assert.equal(soloSummary.compactLabel, 'Trend only');

  const noneSummary = getVisibilitySummary(createStrategiesState(false), SAMPLE_COUNTS);
  assert.equal(noneSummary.activeCount, 0);
  assert.equal(noneSummary.noneVisible, true);
  assert.equal(noneSummary.visibleZoneCount, 0);
  assert.equal(noneSummary.compactLabel, 'Hidden');

  const partial = toggleStrategyVisibility(selectSingleStrategy('RTP'), 'GRBRK');
  const partialSummary = getVisibilitySummary(partial, SAMPLE_COUNTS);
  assert.equal(partialSummary.activeCount, 2);
  assert.equal(partialSummary.visibleZoneCount, 7);
  assert.equal(partialSummary.compactLabel, '2/6');
});

test('parseStoredVisibility gracefully handles malformed or partial JSON', () => {
  assert.deepEqual(parseStoredVisibility(null), createStrategiesState(true));
  assert.deepEqual(parseStoredVisibility('{bad-json'), createStrategiesState(true));

  const parsed = parseStoredVisibility(JSON.stringify({ RTP: false, LP: false, KINK: 'nope' }));
  assert.equal(parsed.RTP, false);
  assert.equal(parsed.LP, false);
  assert.equal(parsed.KINK, true);
  assert.equal(parsed.GRBRK, true);
});

test('reconcileSelectedZoneId and filterVisibleZones respect visibility state', () => {
  const zones = [makeZone('z-rtp', 'RTP'), makeZone('z-lp', 'LP')];
  const onlyRtp = selectSingleStrategy('RTP');

  assert.equal(filterVisibleZones(zones, onlyRtp).length, 1);
  assert.equal(filterVisibleZones(zones, onlyRtp)[0].id, 'z-rtp');

  assert.equal(reconcileSelectedZoneId('z-rtp', zones, onlyRtp), 'z-rtp');
  assert.equal(reconcileSelectedZoneId('z-lp', zones, onlyRtp), null);
  assert.equal(reconcileSelectedZoneId('missing', zones, onlyRtp), null);
});
