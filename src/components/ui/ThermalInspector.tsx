import React, { useEffect, useState } from 'react';
import { FUEL_CATALOG } from '../../assets/fuelCatalog';
import { simRuntime } from '../../engine/simRuntime';
import { useSimStore } from '../../store/useSimStore';

interface FuelTelemetryRow {
  id: string;
  label: string;
  state: string;
  maxSurfC: number;
  maxCoreC: number;
  waterG: number;
  scorchPct: number;
  charPct: number;
  minO2: number;
  maxAirMs: number;
}

interface InspectorData {
  simTimeSec: number;
  totalWatts: number;
  activeSources: number;
  matchActive: boolean;
  matchSec: number;
  matchTilt: number;
  matchReason: string;
  airflowActive: boolean;
  airflowSpeed: number;
  rows: FuelTelemetryRow[];
}

/**
 * Dev-only Thermal Inspector (`import.meta.env.DEV`, next to `PerfToggle`).
 * Polls `simRuntime` at 5 Hz so zero `setState` happens inside `useFrame`,
 * while keeping the player HUD 100% diegetic.
 */
export const ThermalInspectorToggle: React.FC = () => {
  const show = useSimStore((s) => s.showThermalInspector);
  const toggle = useSimStore((s) => s.toggleThermalInspector);

  if (!import.meta.env.DEV) return null;

  return (
    <button
      type="button"
      className={`hud-chip ${show ? 'hud-chip--active' : ''}`}
      onClick={toggle}
      title="Toggle dev-only live thermal telemetry inspector"
    >
      {show ? 'Thermal: ON' : 'Thermal: OFF'}
    </button>
  );
};

export const ThermalInspectorPanel: React.FC = () => {
  const show = useSimStore((s) => s.showThermalInspector);
  const [data, setData] = useState<InspectorData | null>(null);

  useEffect(() => {
    if (!import.meta.env.DEV || !show) return;

    const sample = () => {
      const fuels = useSimStore.getState().placedFuels;
      const snap = simRuntime.lastSnapshot;
      const m = simRuntime.matchstick;
      const af = simRuntime.airflowTool;

      const rows: FuelTelemetryRow[] = [];
      for (const item of fuels) {
        const nodes = simRuntime.engine.getNodes(item.id);
        if (!nodes || nodes.length === 0) continue;

        let maxSurfC = 0;
        let maxCoreC = 0;
        let waterKg = 0;
        let maxScorch = 0;
        let maxChar = 0;
        let minO2 = 1;
        let maxAirMs = 0;
        let hotState = 'ambient';
        const rank: Record<string, number> = {
          ambient: 0,
          drying: 1,
          scorched: 2,
          smoldering: 3,
          flaming: 4,
          ember: 5,
          ash: 6,
        };

        for (const n of nodes) {
          if (n.surfaceTempC > maxSurfC) maxSurfC = n.surfaceTempC;
          if (n.coreTempC > maxCoreC) maxCoreC = n.coreTempC;
          waterKg += n.waterMassKg;
          if (n.scorchFraction > maxScorch) maxScorch = n.scorchFraction;
          if (n.charFraction > maxChar) maxChar = n.charFraction;
          if (n.oxygenAccess < minO2) minO2 = n.oxygenAccess;
          if (n.localAirflowMs > maxAirMs) maxAirMs = n.localAirflowMs;
          if ((rank[n.state] ?? 0) > (rank[hotState] ?? 0)) {
            hotState = n.state;
          }
        }

        // Show active / warmed items first, plus top 8
        rows.push({
          id: item.id,
          label: FUEL_CATALOG[item.fuelType].shortLabel,
          state: hotState,
          maxSurfC,
          maxCoreC,
          waterG: waterKg * 1000,
          scorchPct: maxScorch * 100,
          charPct: maxChar * 100,
          minO2,
          maxAirMs,
        });
      }

      rows.sort((a, b) => b.maxSurfC - a.maxSurfC);

      const sources = snap?.activeHeatSources ?? [];
      const totalWatts = sources.reduce((sum, s) => sum + s.powerWatts, 0);

      setData({
        simTimeSec: simRuntime.engine.timeSec,
        totalWatts,
        activeSources: sources.length,
        matchActive: m.active,
        matchSec: m.remainingSeconds,
        matchTilt: m.tiltDeg,
        matchReason: m.extinguishedReason,
        airflowActive: af.active,
        airflowSpeed: af.speedMs,
        rows: rows.slice(0, 10),
      });
    };

    sample();
    const timer = window.setInterval(sample, 200);
    return () => window.clearInterval(timer);
  }, [show]);

  if (!import.meta.env.DEV || !show || !data) return null;

  return (
    <aside className="dev-inspector" aria-label="Dev Thermal Inspector">
      <div className="dev-inspector__header">
        <span>Thermal Inspector (DEV)</span>
        <span>
          t={data.simTimeSec.toFixed(0)}s · {data.totalWatts.toFixed(0)} W ({data.activeSources})
        </span>
      </div>
      <div className="dev-inspector__meta">
        <span>
          Match: {data.matchActive ? `LIT ${data.matchSec.toFixed(1)}s (${data.matchTilt}°)` : data.matchReason}
        </span>
        <span>
          Airflow: {data.airflowActive ? `${data.airflowSpeed.toFixed(1)} m/s` : 'off'}
        </span>
      </div>
      <table className="dev-inspector__table">
        <thead>
          <tr>
            <th>Fuel</th>
            <th>State</th>
            <th>Surf</th>
            <th>Core</th>
            <th>H2O</th>
            <th>Sc/Ch</th>
            <th>O2</th>
          </tr>
        </thead>
        <tbody>
          {data.rows.map((r) => (
            <tr key={r.id} className={r.maxSurfC > 95 ? 'dev-inspector__hot' : ''}>
              <td>{r.label}</td>
              <td>{r.state}</td>
              <td>{r.maxSurfC.toFixed(0)}°</td>
              <td>{r.maxCoreC.toFixed(0)}°</td>
              <td>{r.waterG.toFixed(1)}g</td>
              <td>
                {r.scorchPct.toFixed(0)}/{r.charPct.toFixed(0)}
              </td>
              <td>{(r.minO2 * 100).toFixed(0)}%</td>
            </tr>
          ))}
        </tbody>
      </table>
    </aside>
  );
};
