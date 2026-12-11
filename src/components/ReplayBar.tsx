import React from 'react';
import { Pause, Play, SkipBack, SkipForward, X } from 'lucide-react';

interface ReplayBarProps {
  currentIndex: number;
  totalBars: number;
  playing: boolean;
  speed: 1 | 2;
  onTogglePlay: () => void;
  onStepBack: () => void;
  onStepForward: () => void;
  onToggleSpeed: () => void;
  onExit: () => void;
}

export const ReplayBar: React.FC<ReplayBarProps> = ({
  currentIndex,
  totalBars,
  playing,
  speed,
  onTogglePlay,
  onStepBack,
  onStepForward,
  onToggleSpeed,
  onExit
}) => {
  return (
    <div
      role="region"
      aria-label="Bar replay controls"
      className="absolute bottom-9 left-1/2 z-20 flex -translate-x-1/2 items-center gap-2 rounded border border-[#29364B] bg-[#101622]/95 px-3 py-1.5 text-xs shadow-xl"
    >
      <span className="font-semibold text-[#93C5FD] whitespace-nowrap">Replay</span>
      <span className="text-[#475569]" aria-hidden="true">
        ·
      </span>
      <span className="font-mono tabular-nums text-[11px] text-[#CBD5E1] whitespace-nowrap">
        Bar {currentIndex} / {totalBars}
      </span>

      <div className="ml-1 flex items-center gap-1">
        <button
          type="button"
          onClick={onStepBack}
          aria-label="Step back one candle"
          className="rounded p-1.5 text-[#CBD5E1] hover:bg-[#1C2638] hover:text-white cursor-pointer"
        >
          <SkipBack className="h-3.5 w-3.5" />
        </button>
        <button
          type="button"
          onClick={onTogglePlay}
          aria-label={playing ? 'Pause replay' : 'Play replay'}
          className="rounded bg-[#2563EB] p-1.5 text-white hover:bg-[#1D4ED8] cursor-pointer"
        >
          {playing ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
        </button>
        <button
          type="button"
          onClick={onStepForward}
          aria-label="Step forward one candle"
          className="rounded p-1.5 text-[#CBD5E1] hover:bg-[#1C2638] hover:text-white cursor-pointer"
        >
          <SkipForward className="h-3.5 w-3.5" />
        </button>
        <button
          type="button"
          onClick={onToggleSpeed}
          aria-label="Toggle replay speed"
          className="ml-1 rounded border border-[#273348] px-2 py-1 font-mono text-[11px] text-[#CBD5E1] hover:border-[#3B82F6] hover:text-white cursor-pointer"
        >
          {speed}x
        </button>
      </div>

      <button
        type="button"
        onClick={onExit}
        aria-label="Exit replay mode"
        className="ml-1 rounded p-1 text-[#8A98AD] hover:bg-[#232D3F] hover:text-white cursor-pointer"
      >
        <X className="h-3.5 w-3.5" />
      </button>
    </div>
  );
};
