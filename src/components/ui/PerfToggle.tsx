import React from 'react';
import { useSimStore } from '../../store/useSimStore';

/**
 * Dev-only toggle for r3f-perf telemetry overlay.
 */
export const PerfToggle: React.FC = () => {
  const showPerf = useSimStore((s) => s.showPerf);
  const togglePerf = useSimStore((s) => s.togglePerf);

  if (!import.meta.env.DEV) {
    return null;
  }

  return (
    <button
      type="button"
      className={`hud-chip ${showPerf ? 'hud-chip--active' : ''}`}
      onClick={togglePerf}
      title="Toggle r3f-perf GPU/FPS profiler"
    >
      {showPerf ? 'Perf: ON' : 'Perf: OFF'}
    </button>
  );
};
