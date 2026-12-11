import React from 'react';
import {
  Maximize2,
  PanelRightClose,
  PanelRightOpen,
  Play,
  RefreshCw,
  Tag
} from 'lucide-react';
import type { LiveSpotQuote } from '../engine/liveMarketParser';
import {
  STRATEGY_ORDER,
  getVisibilitySummary,
  type StrategyVisibilityMap
} from '../engine/strategyVisibility';
import {
  STRATEGY_META,
  type Candle,
  type StrategyType,
  type Timeframe
} from '../engine/types';
import { StrategyLayersPopover } from './StrategyLayersPopover';

interface TopToolbarProps {
  timeframe: Timeframe;
  onTimeframeChange: (tf: Timeframe) => void;
  lastCandle: Candle | undefined;
  prevCandle: Candle | undefined;
  liveQuote: LiveSpotQuote | null;
  isRefreshing: boolean;
  onRefresh: () => void;
  trendBias: 'Bullish' | 'Bearish' | 'Pullback';
  visibleStrategies: StrategyVisibilityMap;
  onToggleStrategy: (type: StrategyType) => void;
  onIsolateStrategy: (type: StrategyType) => void;
  onShowAllStrategies: () => void;
  onHideAllStrategies: () => void;
  strategyCounts: Record<StrategyType, number>;
  showLabels: boolean;
  onToggleLabels: () => void;
  isReplay: boolean;
  onToggleReplay: () => void;
  onResetView: () => void;
  inspectorOpen: boolean;
  onToggleInspector: () => void;
}

const TIMEFRAMES: Timeframe[] = ['M15', 'H1', 'H4', 'D1', 'W1'];

export const TopToolbar: React.FC<TopToolbarProps> = ({
  timeframe,
  onTimeframeChange,
  lastCandle,
  prevCandle,
  liveQuote,
  isRefreshing,
  onRefresh,
  trendBias,
  visibleStrategies,
  onToggleStrategy,
  onIsolateStrategy,
  onShowAllStrategies,
  onHideAllStrategies,
  strategyCounts,
  showLabels,
  onToggleLabels,
  isReplay,
  onToggleReplay,
  onResetView,
  inspectorOpen,
  onToggleInspector
}) => {
  const price = !isReplay && liveQuote ? liveQuote.mid : (lastCandle?.close ?? 0);
  const change = lastCandle && prevCandle ? price - prevCandle.close : 0;
  const changePct = prevCandle && prevCandle.close ? (change / prevCandle.close) * 100 : 0;
  const isPositive = change >= 0;
  const summary = getVisibilitySummary(visibleStrategies, strategyCounts);

  return (
    <header className="flex h-12 w-full shrink-0 items-center justify-between gap-1.5 sm:gap-2 border-b border-[#1E2736] bg-[#10151F] px-2 sm:px-3 text-xs select-none overflow-hidden">
      {/* Zone 1: Instrument Identity & Timeframe Selector */}
      <div className="flex items-center gap-1.5 sm:gap-3 min-w-0 shrink-0">
        <div className="flex items-baseline gap-1.5 sm:gap-2 pr-1.5 sm:pr-2 border-r border-[#1E2736]">
          <span className="text-[12px] sm:text-sm font-bold tracking-tight text-[#F8FAFC] whitespace-nowrap">
            XAUUSD
          </span>
          <span
            data-testid="live-spot-price"
            className="hidden sm:inline font-mono tabular-nums text-[12px] sm:text-[13px] font-semibold text-[#F8FAFC] whitespace-nowrap"
          >
            {price > 0 ? price.toFixed(2) : '—'}
          </span>
          <span
            className={`hidden md:inline font-mono tabular-nums text-[11px] whitespace-nowrap ${
              isPositive ? 'text-[#10B981]' : 'text-[#EF4444]'
            }`}
          >
            {isPositive ? '+' : ''}
            {change.toFixed(2)} ({isPositive ? '+' : ''}
            {changePct.toFixed(2)}%)
          </span>
          {!isReplay && liveQuote && (
            <span
              className="hidden 2xl:inline font-mono tabular-nums text-[10.5px] text-[#7A89A0] whitespace-nowrap"
              title={`Source: ${liveQuote.source}`}
            >
              <span aria-hidden="true">·</span> B {liveQuote.bid.toFixed(2)} / A {liveQuote.ask.toFixed(2)}
            </span>
          )}
          <span className="hidden 2xl:inline text-[11px] text-[#7A89A0] whitespace-nowrap">
            <span aria-hidden="true">·</span> {trendBias}
          </span>
        </div>

        {/* Timeframe Segmented Control */}
        <div
          role="group"
          aria-label="Chart timeframe"
          className="flex items-center gap-0.5 rounded bg-[#0B0E14] p-0.5 border border-[#1E2736]"
        >
          {TIMEFRAMES.map((tf) => {
            const active = tf === timeframe;
            return (
              <button
                key={tf}
                type="button"
                aria-pressed={active}
                onClick={() => onTimeframeChange(tf)}
                className={`px-1 sm:px-2 py-1 text-[10px] sm:text-[11px] font-semibold rounded-sm transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-2 focus-visible:outline-[#3B82F6] ${
                  active
                    ? 'bg-[#2563EB] text-white'
                    : 'text-[#8A98AD] hover:text-[#F1F5F9] hover:bg-[#171E2C]'
                }`}
              >
                {tf}
              </button>
            );
          })}
        </div>
      </div>

      {/* Zone 2: Strategy Area Layer Toggles & Selector */}
      <div
        role="group"
        aria-label="Strategy area filters"
        className="flex items-center gap-1 shrink-0"
      >
        <div className="hidden xl:flex items-center gap-1">
          <button
            type="button"
            onClick={onShowAllStrategies}
            aria-pressed={summary.allVisible}
            title="Show all strategy layers"
            className={`px-2 py-1 text-[11px] font-medium rounded transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-2 focus-visible:outline-[#3B82F6] ${
              summary.allVisible
                ? 'bg-[#1C2536] text-[#F8FAFC]'
                : 'text-[#7A89A0] hover:text-[#E2E8F0] hover:bg-[#151C28]'
            }`}
          >
            All
          </button>

          <button
            type="button"
            onClick={onHideAllStrategies}
            aria-pressed={summary.noneVisible}
            title="Hide all strategy layers"
            className={`px-2 py-1 text-[11px] font-medium rounded transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-2 focus-visible:outline-[#3B82F6] ${
              summary.noneVisible
                ? 'bg-[#1C2536] text-[#F8FAFC]'
                : 'text-[#7A89A0] hover:text-[#E2E8F0] hover:bg-[#151C28]'
            }`}
          >
            None
          </button>

          {STRATEGY_ORDER.map((type) => {
            const meta = STRATEGY_META[type];
            const active = visibleStrategies[type];
            const isSolo = summary.soloType === type;
            const count = strategyCounts[type] ?? 0;
            return (
              <button
                key={type}
                type="button"
                aria-pressed={active}
                aria-label={`Toggle ${meta.name}`}
                onClick={() => onToggleStrategy(type)}
                onDoubleClick={() => onIsolateStrategy(type)}
                className={`flex items-center gap-1.5 px-1.5 py-1 text-[11px] font-medium rounded border transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-2 focus-visible:outline-[#3B82F6] ${
                  isSolo
                    ? 'border-[#3B82F6] bg-[#16233A] text-[#F8FAFC]'
                    : active
                      ? 'border-[#293548] bg-[#161D2B] text-[#E6ECF5]'
                      : 'border-transparent text-[#5E6D82] hover:text-[#94A3B8] hover:bg-[#141A24]'
                }`}
                title={`Click to toggle ${meta.name} · Double-click to select only ${meta.shortName}`}
              >
                <span
                  aria-hidden="true"
                  className="inline-block h-2 w-2 rounded-[2px] shrink-0"
                  style={{
                    backgroundColor: active ? meta.color : '#334155'
                  }}
                />
                <span>{meta.shortName}</span>
                <span className="font-mono tabular-nums text-[10px] text-[#7A89A0]">
                  {count}
                </span>
              </button>
            );
          })}
        </div>

        <StrategyLayersPopover
          visibleStrategies={visibleStrategies}
          strategyCounts={strategyCounts}
          onToggleStrategy={onToggleStrategy}
          onIsolateStrategy={onIsolateStrategy}
          onShowAllStrategies={onShowAllStrategies}
          onHideAllStrategies={onHideAllStrategies}
        />
      </div>

      {/* Zone 3: Chart Actions */}
      <div className="flex items-center gap-1 sm:gap-1.5 shrink-0">
        <button
          type="button"
          aria-pressed={showLabels}
          onClick={onToggleLabels}
          aria-label="Toggle area labels"
          title="Toggle zone labels on chart"
          className={`hidden md:inline-flex items-center gap-1.5 px-2.5 py-1.5 text-[11px] font-medium rounded border transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-2 focus-visible:outline-[#3B82F6] ${
            showLabels
              ? 'border-[#2A374C] bg-[#161E2D] text-[#E2E8F0]'
              : 'border-transparent text-[#7A89A0] hover:text-[#E2E8F0] hover:bg-[#151C28]'
          }`}
        >
          <Tag className="h-3.5 w-3.5" />
          <span>Labels</span>
        </button>

        <button
          type="button"
          aria-pressed={isReplay}
          onClick={onToggleReplay}
          aria-label="Toggle bar replay mode"
          title="Bar replay mode"
          className={`inline-flex items-center gap-1.5 p-1.5 sm:px-2.5 sm:py-1.5 text-[11px] font-medium rounded border transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-2 focus-visible:outline-[#3B82F6] ${
            isReplay
              ? 'border-[#2563EB] bg-[#2563EB]/20 text-[#93C5FD]'
              : 'border-[#232D3F] bg-[#141A26] text-[#CBD5E1] hover:border-[#33415C] hover:text-white'
          }`}
        >
          <Play className="h-3.5 w-3.5" />
          <span className="hidden sm:inline">Replay</span>
        </button>

        <button
          type="button"
          onClick={onRefresh}
          aria-label="Refresh live XAUUSD data"
          title="Refresh live market feed"
          className="hidden sm:inline-flex items-center justify-center p-1.5 rounded border border-[#232D3F] bg-[#141A26] text-[#94A3B8] hover:border-[#33415C] hover:text-white transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-[#3B82F6]"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${isRefreshing ? 'animate-spin text-[#60A5FA]' : ''}`} />
        </button>

        <button
          type="button"
          onClick={onResetView}
          aria-label="Reset chart zoom and scale"
          title="Fit chart view"
          className="hidden sm:inline-flex items-center justify-center p-1.5 rounded border border-[#232D3F] bg-[#141A26] text-[#94A3B8] hover:border-[#33415C] hover:text-white transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-[#3B82F6]"
        >
          <Maximize2 className="h-3.5 w-3.5" />
        </button>

        <button
          type="button"
          aria-expanded={inspectorOpen}
          onClick={onToggleInspector}
          aria-label={inspectorOpen ? 'Hide strategy inspector panel' : 'Show strategy inspector panel'}
          title="Toggle strategy zones panel"
          className={`inline-flex items-center gap-1.5 p-1.5 sm:px-2.5 sm:py-1.5 text-[11px] font-medium rounded border transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-2 focus-visible:outline-[#3B82F6] ${
            inspectorOpen
              ? 'border-[#2B394F] bg-[#192233] text-[#F8FAFC]'
              : 'border-[#232D3F] bg-[#141A26] text-[#CBD5E1] hover:border-[#33415C] hover:text-white'
          }`}
        >
          {inspectorOpen ? (
            <PanelRightClose className="h-3.5 w-3.5" />
          ) : (
            <PanelRightOpen className="h-3.5 w-3.5" />
          )}
          <span className="hidden sm:inline">Zones</span>
        </button>
      </div>
    </header>
  );
};
