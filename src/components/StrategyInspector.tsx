import React, { useState } from 'react';
import {
  ArrowDownRight,
  ArrowUpRight,
  BookOpen,
  Crosshair,
  Eye,
  Layers,
  X
} from 'lucide-react';
import {
  STRATEGY_ORDER,
  filterVisibleZones,
  getVisibilitySummary,
  type StrategyVisibilityMap
} from '../engine/strategyVisibility';
import {
  STRATEGY_META,
  type StrategyType,
  type StrategyZone,
  type Timeframe,
  type TimeframeBias
} from '../engine/types';

interface StrategyInspectorProps {
  open: boolean;
  onClose: () => void;
  timeframe: Timeframe;
  onTimeframeChange: (tf: Timeframe) => void;
  mtfContext: TimeframeBias[];
  zones: StrategyZone[];
  visibleStrategies: StrategyVisibilityMap;
  strategyCounts: Record<StrategyType, number>;
  onToggleStrategy: (type: StrategyType) => void;
  onIsolateStrategy: (type: StrategyType) => void;
  onSelectSingleStrategy: (type: StrategyType) => void;
  onShowAllStrategies: () => void;
  onHideAllStrategies: () => void;
  selectedZoneId: string | null;
  onSelectZone: (zone: StrategyZone | null) => void;
}

export const StrategyInspector: React.FC<StrategyInspectorProps> = ({
  open,
  onClose,
  timeframe,
  onTimeframeChange,
  mtfContext,
  zones,
  visibleStrategies,
  strategyCounts,
  onToggleStrategy,
  onIsolateStrategy,
  onSelectSingleStrategy,
  onShowAllStrategies,
  onHideAllStrategies,
  selectedZoneId,
  onSelectZone
}) => {
  const [tab, setTab] = useState<'areas' | 'playbook'>('areas');

  if (!open) return null;

  const summary = getVisibilitySummary(visibleStrategies, strategyCounts);
  const selectedZone = zones.find((z) => z.id === selectedZoneId && visibleStrategies[z.type]) ?? null;

  const filteredZones = filterVisibleZones(zones, visibleStrategies);

  // Order most recent first, keeping key levels grouped nicely after active setups
  const sortedZones = [...filteredZones].sort((a, b) => {
    if (a.type === 'HL_LEVEL' && b.type !== 'HL_LEVEL') return 1;
    if (b.type === 'HL_LEVEL' && a.type !== 'HL_LEVEL') return -1;
    return b.startIndex - a.startIndex;
  });

  return (
    <aside
      aria-label="Strategy areas inspector"
      className="fixed inset-y-12 right-0 z-30 flex w-[310px] max-w-[88vw] flex-col border-l border-[#1E2736] bg-[#10151F] text-xs lg:static lg:inset-auto lg:h-full lg:w-[310px] lg:shrink-0"
    >
      {/* Inspector Header & Tabs */}
      <div className="flex items-center justify-between border-b border-[#1E2736] px-3 py-2">
        <div role="tablist" aria-label="Inspector view" className="flex items-center gap-1">
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'areas'}
            onClick={() => setTab('areas')}
            className={`inline-flex items-center gap-1.5 rounded px-2.5 py-1.5 text-[11px] font-semibold transition-colors cursor-pointer ${
              tab === 'areas'
                ? 'bg-[#1D2738] text-[#F8FAFC]'
                : 'text-[#8A98AD] hover:text-[#E2E8F0]'
            }`}
          >
            <Layers className="h-3.5 w-3.5" />
            <span>Chart Areas ({filteredZones.length})</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'playbook'}
            onClick={() => setTab('playbook')}
            className={`inline-flex items-center gap-1.5 rounded px-2.5 py-1.5 text-[11px] font-semibold transition-colors cursor-pointer ${
              tab === 'playbook'
                ? 'bg-[#1D2738] text-[#F8FAFC]'
                : 'text-[#8A98AD] hover:text-[#E2E8F0]'
            }`}
          >
            <BookOpen className="h-3.5 w-3.5" />
            <span>Playbook</span>
          </button>
        </div>

        <button
          type="button"
          onClick={onClose}
          aria-label="Close inspector panel"
          className="rounded p-1 text-[#7A89A0] hover:bg-[#192232] hover:text-white transition-colors cursor-pointer"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      {tab === 'areas' ? (
        <div className="flex flex-1 flex-col overflow-hidden">
          {/* Multi-Timeframe Structural Context Strip */}
          <div className="border-b border-[#1E2736] px-3 py-2.5">
            <div className="mb-1.5 flex items-center justify-between text-[11px] text-[#7A89A0]">
              <span className="font-medium text-[#CBD5E1]">XAUUSD Context Alignment</span>
              <span>Click to switch</span>
            </div>
            <div className="grid grid-cols-5 gap-1">
              {mtfContext.map((item) => {
                const isCurrent = item.timeframe === timeframe;
                const biasColor =
                  item.bias === 'Bullish'
                    ? 'text-[#10B981]'
                    : item.bias === 'Bearish'
                      ? 'text-[#EF4444]'
                      : 'text-[#F59E0B]';
                return (
                  <button
                    key={item.timeframe}
                    type="button"
                    onClick={() => onTimeframeChange(item.timeframe)}
                    className={`flex flex-col items-center rounded border py-1.5 px-1 transition-colors cursor-pointer ${
                      isCurrent
                        ? 'border-[#3B82F6] bg-[#162033]'
                        : 'border-[#1C2536] bg-[#0C1018] hover:border-[#2C3A52]'
                    }`}
                  >
                    <span className="font-mono text-[10.5px] font-semibold text-[#E2E8F0]">
                      {item.timeframe}
                    </span>
                    <span className={`text-[10px] font-medium ${biasColor}`}>
                      {item.bias === 'Pullback' ? 'Pull' : item.bias.slice(0, 4)}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Unified Chart Strategy Layers (Desktop + Mobile) */}
          <div className="border-b border-[#1E2736] px-3 py-2.5">
            <div className="mb-2 flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 min-w-0">
                <span className="text-[11px] font-medium text-[#CBD5E1] whitespace-nowrap">
                  Chart Layers
                </span>
                <span className="text-[#475569]" aria-hidden="true">
                  ·
                </span>
                <span className="font-mono tabular-nums text-[10.5px] text-[#7A89A0] truncate">
                  {summary.compactLabel}
                </span>
              </div>
              <div className="flex items-center gap-1 shrink-0">
                <button
                  type="button"
                  onClick={onShowAllStrategies}
                  aria-pressed={summary.allVisible}
                  className={`rounded px-1.5 py-0.5 text-[10.5px] font-medium transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-[#3B82F6] ${
                    summary.allVisible
                      ? 'bg-[#2563EB] text-white'
                      : 'text-[#8A98AD] hover:bg-[#192232] hover:text-white'
                  }`}
                >
                  All
                </button>
                <button
                  type="button"
                  onClick={onHideAllStrategies}
                  aria-pressed={summary.noneVisible}
                  className={`rounded px-1.5 py-0.5 text-[10.5px] font-medium transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-[#3B82F6] ${
                    summary.noneVisible
                      ? 'bg-[#2563EB] text-white'
                      : 'text-[#8A98AD] hover:bg-[#192232] hover:text-white'
                  }`}
                >
                  None
                </button>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-1.5">
              {STRATEGY_ORDER.map((type) => {
                const meta = STRATEGY_META[type];
                const active = visibleStrategies[type];
                const isSolo = summary.soloType === type;
                const count = strategyCounts[type] ?? 0;

                return (
                  <div
                    key={type}
                    className={`flex items-center justify-between gap-1 rounded border px-1.5 py-1 transition-colors ${
                      isSolo
                        ? 'border-[#3B82F6] bg-[#16233A]'
                        : active
                          ? 'border-[#253145] bg-[#131A26]'
                          : 'border-[#192130] bg-[#0B0F17]'
                    }`}
                  >
                    <button
                      type="button"
                      aria-pressed={active}
                      aria-label={`Toggle ${meta.name} layer`}
                      onClick={() => onToggleStrategy(type)}
                      className="flex flex-1 min-w-0 items-center gap-1.5 text-left cursor-pointer focus-visible:outline-2 focus-visible:outline-[#3B82F6] rounded-sm"
                    >
                      <span
                        aria-hidden="true"
                        className="h-2 w-2 rounded-[2px] shrink-0"
                        style={{ backgroundColor: active ? meta.color : '#334155' }}
                      />
                      <span
                        className={`truncate text-[10.5px] font-medium ${
                          active ? 'text-[#E6ECF5]' : 'text-[#64748B]'
                        }`}
                      >
                        {meta.shortName}
                      </span>
                      <span className="font-mono tabular-nums text-[10px] text-[#7A89A0] shrink-0">
                        {count}
                      </span>
                    </button>

                    <button
                      type="button"
                      aria-pressed={isSolo}
                      aria-label={isSolo ? `Show all layers from ${meta.name}` : `Only ${meta.name}`}
                      title={isSolo ? 'Click to restore all layers' : `Show only ${meta.name}`}
                      onClick={() => onIsolateStrategy(type)}
                      className={`rounded px-1.5 py-0.5 text-[9.5px] font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-2 focus-visible:outline-[#3B82F6] ${
                        isSolo
                          ? 'bg-[#2563EB] text-white'
                          : 'text-[#7A89A0] hover:bg-[#1E293B] hover:text-[#F8FAFC]'
                      }`}
                    >
                      {isSolo ? 'Solo' : 'Only'}
                    </button>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Selected Zone Trade Plan Detail */}
          {selectedZone && (
            <div className="border-b border-[#1E2736] bg-[#0D131F] px-3 py-3">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <div className="flex items-center gap-1.5">
                    <span
                      className="inline-block h-2 w-2 rounded-[2px] shrink-0"
                      style={{ backgroundColor: STRATEGY_META[selectedZone.type].color }}
                    />
                    <h3 className="font-semibold text-[#F8FAFC] leading-tight">
                      {selectedZone.label}
                    </h3>
                  </div>
                  <div className="mt-1 flex items-center gap-1.5 text-[11px] text-[#8A98AD]">
                    <span className={selectedZone.direction === 'bullish' ? 'text-[#10B981]' : 'text-[#EF4444]'}>
                      {selectedZone.direction === 'bullish' ? 'Long Setup' : 'Short Setup'}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span>{selectedZone.approach}</span>
                    <span aria-hidden="true">·</span>
                    <span className="font-mono tabular-nums text-[#E2E8F0]">
                      1:{selectedZone.riskReward.toFixed(1)}
                    </span>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => onSelectZone(null)}
                  aria-label="Clear selected zone"
                  className="rounded p-1 text-[#64748B] hover:text-white cursor-pointer"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>

              {/* Clean Tabular Trade Levels */}
              <div className="mt-2.5 grid grid-cols-2 gap-x-3 gap-y-1.5 border-y border-[#1C2636] py-2 font-mono tabular-nums text-[11px]">
                <div className="flex items-center justify-between">
                  <span className="text-[#7A89A0]">Entry</span>
                  <span className="text-[#60A5FA] font-medium">
                    {selectedZone.entryPrice.toFixed(2)}
                  </span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-[#7A89A0]">Stop</span>
                  <span className="text-[#F87171] font-medium">
                    {selectedZone.stopLoss.toFixed(2)}
                  </span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-[#7A89A0]">Reward 1</span>
                  <span className="text-[#34D399] font-medium">
                    {selectedZone.target1.toFixed(2)}
                  </span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-[#7A89A0]">Reward 2</span>
                  <span className="text-[#10B981] font-medium">
                    {selectedZone.target2.toFixed(2)}
                  </span>
                </div>
              </div>

              <p className="mt-2 text-[11.5px] leading-relaxed text-[#CBD5E1]">
                {selectedZone.rationale}
              </p>

              <ul className="mt-2 space-y-1 text-[11px] text-[#94A3B8]">
                {selectedZone.checklist.map((item, idx) => (
                  <li key={idx} className="flex items-start gap-1.5">
                    <span className="mt-1 h-1 w-1 rounded-full bg-[#475569] shrink-0" />
                    <span>{item}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}

          {/* Scrollable List of Visible Strategy Areas */}
          <div className="flex-1 overflow-y-auto divide-y divide-[#1A2230]">
            {sortedZones.length === 0 ? (
              <div className="flex flex-col items-center justify-center px-4 py-10 text-center">
                <Crosshair className="h-6 w-6 text-[#475569]" />
                <p className="mt-2 text-xs font-medium text-[#CBD5E1]">
                  No visible strategy areas
                </p>
                <p className="mt-1 text-[11px] text-[#7A89A0]">
                  Enable one or more layers above to map active XAUUSD zones on the chart.
                </p>
                <button
                  type="button"
                  onClick={onShowAllStrategies}
                  className="mt-3 rounded border border-[#2B394F] bg-[#161F2E] px-3 py-1.5 text-[11px] font-medium text-[#E2E8F0] hover:border-[#3B82F6] cursor-pointer"
                >
                  Show All Areas
                </button>
              </div>
            ) : (
              sortedZones.map((zone) => {
                const meta = STRATEGY_META[zone.type];
                const isSelected = zone.id === selectedZoneId;
                const isBull = zone.direction === 'bullish';
                return (
                  <button
                    key={zone.id}
                    type="button"
                    onClick={() => onSelectZone(zone)}
                    className={`w-full px-3 py-2.5 text-left transition-colors cursor-pointer ${
                      isSelected
                        ? 'bg-[#172235]'
                        : 'hover:bg-[#141B28]'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-1.5 min-w-0">
                        <span
                          aria-hidden="true"
                          className="h-2 w-2 rounded-[2px] shrink-0"
                          style={{ backgroundColor: meta.color }}
                        />
                        <span className="truncate font-semibold text-[#F1F5F9]">
                          {zone.shortLabel}
                        </span>
                        <span className="text-[#64748B]" aria-hidden="true">
                          ·
                        </span>
                        <span className="truncate text-[11px] text-[#94A3B8]">
                          {zone.approach}
                        </span>
                      </div>
                      <span
                        className={`inline-flex items-center gap-0.5 text-[11px] font-medium shrink-0 ${
                          isBull ? 'text-[#10B981]' : 'text-[#EF4444]'
                        }`}
                      >
                        {isBull ? (
                          <ArrowUpRight className="h-3.5 w-3.5" />
                        ) : (
                          <ArrowDownRight className="h-3.5 w-3.5" />
                        )}
                        {isBull ? 'Long' : 'Short'}
                      </span>
                    </div>

                    <div className="mt-1 flex items-center justify-between font-mono tabular-nums text-[11px] text-[#8A98AD]">
                      <span>
                        {zone.type === 'HL_LEVEL'
                          ? `$${zone.midPrice.toFixed(2)}`
                          : `$${zone.priceLow.toFixed(2)} – $${zone.priceHigh.toFixed(2)}`}
                      </span>
                      <span className="text-[#CBD5E1]">
                        {zone.status === 'target_hit'
                          ? 'Target Hit'
                          : zone.status === 'tested'
                            ? 'Live Pullback'
                            : 'Active'}
                      </span>
                    </div>
                  </button>
                );
              })
            )}
          </div>
        </div>
      ) : (
        /* Playbook Tab: Concise Strategy Book Reference */
        <div className="flex-1 overflow-y-auto divide-y divide-[#1A2230]">
          {STRATEGY_ORDER.map((type) => {
            const meta = STRATEGY_META[type];
            return (
              <section key={type} className="px-3.5 py-3">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span
                      aria-hidden="true"
                      className="h-2.5 w-2.5 rounded-[2px] shrink-0"
                      style={{ backgroundColor: meta.color }}
                    />
                    <h3 className="font-semibold text-[#F8FAFC]">{meta.name}</h3>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      onSelectSingleStrategy(type);
                      setTab('areas');
                    }}
                    className="inline-flex items-center gap-1 rounded px-2 py-1 text-[10.5px] font-medium text-[#93C5FD] hover:bg-[#192438] transition-colors cursor-pointer"
                  >
                    <Eye className="h-3 w-3" />
                    <span>Isolate</span>
                  </button>
                </div>

                <p className="mt-1.5 text-[11.5px] leading-relaxed text-[#CBD5E1]">
                  {meta.bookSummary}
                </p>

                <ul className="mt-2 space-y-1 text-[11px] text-[#8A98AD]">
                  {meta.rules.map((rule, idx) => (
                    <li key={idx} className="flex items-start gap-1.5">
                      <span className="mt-1.5 h-1 w-1 rounded-full bg-[#475569] shrink-0" />
                      <span>{rule}</span>
                    </li>
                  ))}
                </ul>
              </section>
            );
          })}
        </div>
      )}
    </aside>
  );
};
