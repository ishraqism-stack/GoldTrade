import { STRATEGY_META, type StrategyType, type StrategyZone } from './types';

export const STRATEGY_ORDER: StrategyType[] = [
  'RTP',
  'LP',
  'GRBRK',
  'KINK',
  'HL_LEVEL',
  'TREND_NODE'
];

export type StrategyVisibilityMap = Record<StrategyType, boolean>;

export function createStrategiesState(enabled: boolean): StrategyVisibilityMap {
  return {
    RTP: enabled,
    LP: enabled,
    GRBRK: enabled,
    KINK: enabled,
    HL_LEVEL: enabled,
    TREND_NODE: enabled
  };
}

export function toggleStrategyVisibility(
  current: StrategyVisibilityMap,
  type: StrategyType
): StrategyVisibilityMap {
  return {
    ...current,
    [type]: !current[type]
  };
}

export function selectSingleStrategy(type: StrategyType): StrategyVisibilityMap {
  return {
    RTP: type === 'RTP',
    LP: type === 'LP',
    GRBRK: type === 'GRBRK',
    KINK: type === 'KINK',
    HL_LEVEL: type === 'HL_LEVEL',
    TREND_NODE: type === 'TREND_NODE'
  };
}

export function toggleSoloStrategy(
  current: StrategyVisibilityMap,
  type: StrategyType
): StrategyVisibilityMap {
  const activeTypes = STRATEGY_ORDER.filter((t) => current[t]);
  if (activeTypes.length === 1 && activeTypes[0] === type) {
    return createStrategiesState(true);
  }
  return selectSingleStrategy(type);
}

export interface StrategyVisibilitySummary {
  activeTypes: StrategyType[];
  activeCount: number;
  totalCount: number;
  allVisible: boolean;
  noneVisible: boolean;
  soloType: StrategyType | null;
  visibleZoneCount: number;
  compactLabel: string;
}

export function getVisibilitySummary(
  visible: StrategyVisibilityMap,
  counts: Record<StrategyType, number>
): StrategyVisibilitySummary {
  const activeTypes = STRATEGY_ORDER.filter((t) => visible[t]);
  const activeCount = activeTypes.length;
  const totalCount = STRATEGY_ORDER.length;
  const allVisible = activeCount === totalCount;
  const noneVisible = activeCount === 0;
  const soloType = activeCount === 1 ? activeTypes[0] : null;
  const visibleZoneCount = activeTypes.reduce((sum, t) => sum + (counts[t] ?? 0), 0);

  let compactLabel = `${activeCount}/${totalCount}`;
  if (allVisible) compactLabel = `All (${totalCount})`;
  else if (noneVisible) compactLabel = 'Hidden';
  else if (soloType) compactLabel = `${STRATEGY_META[soloType].shortName} only`;

  return {
    activeTypes,
    activeCount,
    totalCount,
    allVisible,
    noneVisible,
    soloType,
    visibleZoneCount,
    compactLabel
  };
}

export function parseStoredVisibility(raw: string | null): StrategyVisibilityMap {
  if (!raw) return createStrategiesState(true);
  try {
    const parsed = JSON.parse(raw) as Partial<Record<StrategyType, unknown>>;
    if (!parsed || typeof parsed !== 'object') return createStrategiesState(true);
    const next = createStrategiesState(true);
    for (const type of STRATEGY_ORDER) {
      if (typeof parsed[type] === 'boolean') {
        next[type] = parsed[type] as boolean;
      }
    }
    return next;
  } catch {
    return createStrategiesState(true);
  }
}

export function reconcileSelectedZoneId(
  selectedZoneId: string | null,
  zones: StrategyZone[],
  visible: StrategyVisibilityMap
): string | null {
  if (!selectedZoneId) return null;
  const zone = zones.find((z) => z.id === selectedZoneId);
  if (!zone) return null;
  return visible[zone.type] ? selectedZoneId : null;
}

export function filterVisibleZones(
  zones: StrategyZone[],
  visible: StrategyVisibilityMap
): StrategyZone[] {
  return zones.filter((z) => visible[z.type]);
}
