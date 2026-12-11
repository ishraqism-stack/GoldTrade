import React from 'react';
import {
  Crosshair,
  Ruler,
  TrendingUp,
  Square,
  ZoomIn,
  ZoomOut,
  Trash2
} from 'lucide-react';
import type { DrawingTool } from '../engine/types';

interface DrawingRailProps {
  activeTool: DrawingTool;
  onSelectTool: (tool: DrawingTool) => void;
  onZoomIn: () => void;
  onZoomOut: () => void;
  drawingCount: number;
  onClearDrawings: () => void;
}

const TOOLS: Array<{ id: DrawingTool; label: string; icon: React.FC<{ className?: string }> }> = [
  { id: 'crosshair', label: 'Crosshair cursor', icon: Crosshair },
  { id: 'measure', label: 'Measure Gold pips and percentage', icon: Ruler },
  { id: 'trendline', label: 'Draw Trendline', icon: TrendingUp },
  { id: 'zone', label: 'Draw Strategy Zone box', icon: Square }
];

export const DrawingRail: React.FC<DrawingRailProps> = ({
  activeTool,
  onSelectTool,
  onZoomIn,
  onZoomOut,
  drawingCount,
  onClearDrawings
}) => {
  return (
    <aside
      aria-label="Chart drawing tools"
      className="hidden sm:flex w-11 shrink-0 flex-col items-center justify-between border-r border-[#1E2736] bg-[#10151F] py-2.5 select-none"
    >
      <div className="flex flex-col items-center gap-1.5">
        {TOOLS.map((t) => {
          const Icon = t.icon;
          const active = activeTool === t.id;
          return (
            <button
              key={t.id}
              type="button"
              aria-label={t.label}
              aria-pressed={active}
              title={t.label}
              onClick={() => onSelectTool(t.id)}
              className={`flex h-8 w-8 items-center justify-center rounded transition-colors cursor-pointer ${
                active
                  ? 'bg-[#2563EB] text-white'
                  : 'text-[#8A98AD] hover:bg-[#192232] hover:text-[#F1F5F9]'
              }`}
            >
              <Icon className="h-4 w-4" />
            </button>
          );
        })}

        <div className="my-1 h-px w-5 bg-[#1E2736]" />

        <button
          type="button"
          aria-label="Zoom in chart"
          title="Zoom in"
          onClick={onZoomIn}
          className="flex h-8 w-8 items-center justify-center rounded text-[#8A98AD] hover:bg-[#192232] hover:text-[#F1F5F9] transition-colors cursor-pointer"
        >
          <ZoomIn className="h-4 w-4" />
        </button>
        <button
          type="button"
          aria-label="Zoom out chart"
          title="Zoom out"
          onClick={onZoomOut}
          className="flex h-8 w-8 items-center justify-center rounded text-[#8A98AD] hover:bg-[#192232] hover:text-[#F1F5F9] transition-colors cursor-pointer"
        >
          <ZoomOut className="h-4 w-4" />
        </button>
      </div>

      <div className="flex flex-col items-center gap-1.5">
        <button
          type="button"
          aria-label="Clear custom drawings"
          title={drawingCount > 0 ? `Clear ${drawingCount} drawing(s)` : 'No drawings to clear'}
          disabled={drawingCount === 0}
          onClick={onClearDrawings}
          className={`flex h-8 w-8 items-center justify-center rounded transition-colors ${
            drawingCount > 0
              ? 'text-[#94A3B8] hover:bg-[#2A171C] hover:text-[#F87171] cursor-pointer'
              : 'text-[#334155] cursor-not-allowed'
          }`}
        >
          <Trash2 className="h-4 w-4" />
        </button>
      </div>
    </aside>
  );
};
