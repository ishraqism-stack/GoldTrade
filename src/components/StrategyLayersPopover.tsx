import React, { useEffect, useRef, useState } from 'react';
import { Check, ChevronDown, Layers } from 'lucide-react';
import {
  STRATEGY_ORDER,
  getVisibilitySummary,
  type StrategyVisibilityMap
} from '../engine/strategyVisibility';
import { STRATEGY_META, type StrategyType } from '../engine/types';

interface StrategyLayersPopoverProps {
  visibleStrategies: StrategyVisibilityMap;
  strategyCounts: Record<StrategyType, number>;
  onToggleStrategy: (type: StrategyType) => void;
  onIsolateStrategy: (type: StrategyType) => void;
  onShowAllStrategies: () => void;
  onHideAllStrategies: () => void;
}

export const StrategyLayersPopover: React.FC<StrategyLayersPopoverProps> = ({
  visibleStrategies,
  strategyCounts,
  onToggleStrategy,
  onIsolateStrategy,
  onShowAllStrategies,
  onHideAllStrategies
}) => {
  const [open, setOpen] = useState(false);
  const [coords, setCoords] = useState<{ top: number; left: number }>({ top: 52, left: 12 });
  const triggerRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);

  const summary = getVisibilitySummary(visibleStrategies, strategyCounts);

  const updatePosition = () => {
    const btn = triggerRef.current;
    if (!btn) return;
    const rect = btn.getBoundingClientRect();
    const panelWidth = Math.min(312, window.innerWidth - 16);
    const preferredLeft = rect.right - panelWidth;
    const clampedLeft = Math.max(8, Math.min(window.innerWidth - panelWidth - 8, preferredLeft));
    setCoords({
      top: Math.round(rect.bottom + 6),
      left: Math.round(clampedLeft)
    });
  };

  useEffect(() => {
    if (!open) return;
    updatePosition();

    const handlePointerDown = (e: PointerEvent) => {
      const target = e.target as Node;
      if (
        panelRef.current &&
        !panelRef.current.contains(target) &&
        triggerRef.current &&
        !triggerRef.current.contains(target)
      ) {
        setOpen(false);
      }
    };

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setOpen(false);
        triggerRef.current?.focus();
      }
    };

    const handleResize = () => updatePosition();

    window.addEventListener('pointerdown', handlePointerDown);
    window.addEventListener('keydown', handleKeyDown);
    window.addEventListener('resize', handleResize);
    return () => {
      window.removeEventListener('pointerdown', handlePointerDown);
      window.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('resize', handleResize);
    };
  }, [open]);

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        aria-expanded={open}
        aria-haspopup="dialog"
        aria-label={`Select or toggle strategy layers (${summary.compactLabel})`}
        onClick={() => setOpen((v) => !v)}
        className={`inline-flex items-center gap-1 sm:gap-1.5 px-1.5 sm:px-2.5 py-1.5 text-[10.5px] sm:text-[11px] font-medium rounded border transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-2 focus-visible:outline-[#3B82F6] ${
          open || !summary.allVisible
            ? 'border-[#3B82F6]/70 bg-[#162033] text-[#F8FAFC]'
            : 'border-[#232D3F] bg-[#141A26] text-[#CBD5E1] hover:border-[#33415C] hover:text-white'
        }`}
      >
        <Layers className="h-3.5 w-3.5 shrink-0 text-[#93C5FD]" />
        <span className="font-mono tabular-nums">{summary.compactLabel}</span>
        <ChevronDown
          className={`hidden sm:block h-3 w-3 text-[#7A89A0] transition-transform duration-150 ${
            open ? 'rotate-180' : ''
          }`}
        />
      </button>

      {open && (
        <div
          ref={panelRef}
          role="dialog"
          aria-label="Strategy layer selector"
          style={{ top: coords.top, left: coords.left }}
          className="fixed z-50 w-[312px] max-w-[calc(100vw-16px)] rounded border border-[#263246] bg-[#10151F] shadow-2xl text-xs"
        >
          {/* Header with All / None quick controls */}
          <div className="flex items-center justify-between border-b border-[#1E2736] px-3 py-2.5">
            <div>
              <h3 className="text-[12px] font-semibold text-[#F8FAFC]">Strategy Layers</h3>
              <p className="text-[10.5px] font-mono tabular-nums text-[#7A89A0]">
                {summary.activeCount} of {summary.totalCount} active · {summary.visibleZoneCount} areas
              </p>
            </div>
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={onShowAllStrategies}
                aria-pressed={summary.allVisible}
                className={`rounded px-2 py-1 text-[11px] font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-2 focus-visible:outline-[#3B82F6] ${
                  summary.allVisible
                    ? 'bg-[#2563EB] text-white'
                    : 'bg-[#161E2D] text-[#CBD5E1] hover:bg-[#1E293B] hover:text-white'
                }`}
              >
                All
              </button>
              <button
                type="button"
                onClick={onHideAllStrategies}
                aria-pressed={summary.noneVisible}
                className={`rounded px-2 py-1 text-[11px] font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-2 focus-visible:outline-[#3B82F6] ${
                  summary.noneVisible
                    ? 'bg-[#2563EB] text-white'
                    : 'bg-[#161E2D] text-[#CBD5E1] hover:bg-[#1E293B] hover:text-white'
                }`}
              >
                None
              </button>
            </div>
          </div>

          {/* Individual Strategy Toggle + Select-Only Rows */}
          <div className="divide-y divide-[#18202E] py-1">
            {STRATEGY_ORDER.map((type) => {
              const meta = STRATEGY_META[type];
              const active = visibleStrategies[type];
              const isSolo = summary.soloType === type;
              const count = strategyCounts[type] ?? 0;

              return (
                <div
                  key={type}
                  className="flex items-center justify-between gap-2 px-3 py-1.5 hover:bg-[#141B28] transition-colors"
                >
                  <button
                    type="button"
                    role="switch"
                    aria-checked={active}
                    aria-label={`Toggle ${meta.name}`}
                    onClick={() => onToggleStrategy(type)}
                    className="flex flex-1 min-w-0 items-center gap-2 py-1 text-left cursor-pointer focus-visible:outline-2 focus-visible:outline-[#3B82F6] rounded"
                  >
                    <span
                      aria-hidden="true"
                      className={`flex h-4 w-4 shrink-0 items-center justify-center rounded border transition-colors ${
                        active
                          ? 'border-transparent text-[#0B0E14]'
                          : 'border-[#334155] bg-[#0B0E14] text-transparent'
                      }`}
                      style={active ? { backgroundColor: meta.color } : undefined}
                    >
                      <Check className="h-3 w-3 stroke-[3]" />
                    </span>

                    <span
                      className={`truncate text-[11.5px] font-medium ${
                        active ? 'text-[#F1F5F9]' : 'text-[#64748B]'
                      }`}
                    >
                      {meta.name}
                    </span>

                    <span className="ml-auto font-mono tabular-nums text-[10.5px] text-[#7A89A0] shrink-0">
                      {count}
                    </span>
                  </button>

                  <button
                    type="button"
                    aria-pressed={isSolo}
                    aria-label={isSolo ? `Restore all strategies from ${meta.name}` : `Select only ${meta.name}`}
                    onClick={() => onIsolateStrategy(type)}
                    className={`rounded px-2 py-1 text-[10.5px] font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-2 focus-visible:outline-[#3B82F6] ${
                      isSolo
                        ? 'bg-[#2563EB] text-white'
                        : 'border border-[#232E40] bg-[#0D121B] text-[#94A3B8] hover:border-[#3B82F6] hover:text-white'
                    }`}
                  >
                    {isSolo ? 'Selected' : 'Only'}
                  </button>
                </div>
              );
            })}
          </div>

          <div className="border-t border-[#1E2736] bg-[#0D121B] px-3 py-2 text-[10.5px] text-[#7A89A0]">
            Toggle layers individually or pick <span className="text-[#CBD5E1]">Only</span> to isolate one strategy.
          </div>
        </div>
      )}
    </>
  );
};
