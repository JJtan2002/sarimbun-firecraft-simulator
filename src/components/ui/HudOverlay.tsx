import React, { useEffect, useState } from 'react';
import { FUEL_CATALOG, FUEL_ORDER } from '../../assets/fuelCatalog';
import { setFireAudioMuted } from '../../audio/fireAudio';
import type { FireLayPresetId, GrabPosture } from '../../engine/simRuntime';
import type { DiegeticEventKind, InteractionMode, WeatherPresetId } from '../../engine/types';
import { useSimStore } from '../../store/useSimStore';
import { PerfToggle } from './PerfToggle';
import { ThermalInspectorPanel, ThermalInspectorToggle } from './ThermalInspector';

const LAY_PRESETS: { id: FireLayPresetId; label: string }[] = [
  { id: 'ready_teepee', label: 'Teepee' },
  { id: 'log_cabin', label: 'Log Cabin' },
  { id: 'empty_pit', label: 'Empty' },
];

const MODES: { id: InteractionMode; label: string }[] = [
  { id: 'grab', label: 'Arrange' },
  { id: 'matchstick', label: 'Match' },
  { id: 'airflow', label: 'Blow / Fan' },
  { id: 'inspect', label: 'Snap Test' },
];

const POSTURES: { id: GrabPosture; label: string }[] = [
  { id: 'auto', label: 'Auto-Lean' },
  { id: 'flat', label: 'Flat' },
  { id: 'lean', label: 'Lean' },
  { id: 'roast', label: 'Roast' },
];

const WEATHER_OPTIONS: { id: WeatherPresetId; label: string }[] = [
  { id: 'humid_dusk', label: 'Humid Dusk' },
  { id: 'post_rain', label: 'Post-Rain' },
  { id: 'dry_spell', label: 'Dry Spell' },
];

const TIME_SCALES = [1, 5, 20, 60];

const DEBRIEF_COPY: Record<DiegeticEventKind, { title: string; body: string }> = {
  boiling_steam: {
    title: 'Boiling Steam (100°C Wall)',
    body: 'Water is boiling off at 100°C — the flame ran out of heat before drying the wet fuel.',
  },
  surface_scorch_only: {
    title: 'Surface Scorch Only',
    body: 'Flash fuel burned too fast to heat the thick log — add thin dry twigs as a kindling bridge.',
  },
  oxygen_smother: {
    title: 'Oxygen Smother',
    body: 'Airflow choked — avoid packing flat leaves or crushing tinder under heavy wood.',
  },
  airflow_blowout: {
    title: 'Airflow Blowout',
    body: 'Airflow was too strong for a fragile flame — shield from gusts and blow gently.',
  },
  twig_creak_warning: {
    title: 'Twig Load Warning',
    body: 'A thin twig is sagging under heavy weight or char — support heavy logs on thicker base wood.',
  },
  fracture_snap: {
    title: 'Structural Snap',
    body: 'Thin twigs lose strength quickly under heavy logs or slight burn-through.',
  },
};

export const HudOverlay: React.FC = () => {
  const stage = useSimStore((s) => s.stage);
  const graphicsQuality = useSimStore((s) => s.graphicsQuality);
  const timeScale = useSimStore((s) => s.timeScale);
  const interactionMode = useSimStore((s) => s.interactionMode);
  const layPreset = useSimStore((s) => s.layPreset);
  const weatherPreset = useSimStore((s) => s.environment.preset);
  const [muted, setMuted] = useState(false);
  const snapToast = useSimStore((s) => s.snapToast);
  const showDebriefLens = useSimStore((s) => s.showDebriefLens);
  const recentDiegeticEvents = useSimStore((s) => s.recentDiegeticEvents);
  const grabStatus = useSimStore((s) => s.grabStatus);
  const matchstick = useSimStore((s) => s.matchstick);
  const airflowSpeedMs = useSimStore((s) => s.airflowSpeedMs);

  const setStage = useSimStore((s) => s.setStage);
  const setGraphicsQuality = useSimStore((s) => s.setGraphicsQuality);
  const setTimeScale = useSimStore((s) => s.setTimeScale);
  const setMode = useSimStore((s) => s.setMode);
  const setWeatherPreset = useSimStore((s) => s.setWeatherPreset);
  const loadLayPreset = useSimStore((s) => s.loadLayPreset);
  const spawnAndGrabFuel = useSimStore((s) => s.spawnAndGrabFuel);
  const removeFuelItem = useSimStore((s) => s.removeFuelItem);
  const setGrabPosture = useSimStore((s) => s.setGrabPosture);
  const refillMatchbox = useSimStore((s) => s.refillMatchbox);
  const setAirflowSpeedMs = useSimStore((s) => s.setAirflowSpeedMs);
  const toggleDebriefLens = useSimStore((s) => s.toggleDebriefLens);
  const clearSnapToast = useSimStore((s) => s.clearSnapToast);

  useEffect(() => {
    if (!snapToast) return;
    const timer = window.setTimeout(() => clearSnapToast(), 2800);
    return () => window.clearTimeout(timer);
  }, [snapToast, clearSnapToast]);

  if (stage === 'lobby') {
    return (
      <div className="hud-root" aria-label="Sarimbun Lobby">
        <header className="hud-topbar">
          <div className="hud-brand">
            <span className="hud-title">Sarimbun Firecraft Simulator</span>
            <span className="hud-badge">Phase 1 MVP</span>
          </div>
          <div className="hud-top-actions">
            <PerfToggle />
            <button
              type="button"
              className="hud-chip"
              onClick={() =>
                setGraphicsQuality(graphicsQuality === 'ultra' ? 'balanced' : 'ultra')
              }
            >
              Quality: {graphicsQuality === 'ultra' ? 'Ultra' : 'Balanced'}
            </button>
          </div>
        </header>

        <footer className="hud-dock">
          <div className="hud-panel" role="group" aria-label="Weather Preset">
            {WEATHER_OPTIONS.map((opt) => (
              <button
                key={opt.id}
                type="button"
                className={`hud-btn ${weatherPreset === opt.id ? 'hud-btn--active' : ''}`}
                onClick={() => setWeatherPreset(opt.id)}
              >
                {opt.label}
              </button>
            ))}
          </div>

          <button
            type="button"
            className="hud-chip hud-chip--active"
            style={{ pointerEvents: 'auto', padding: '10px 22px', fontSize: 13 }}
            onClick={() => setStage('firecraft')}
          >
            Enter Firecraft Pit
          </button>
        </footer>
      </div>
    );
  }

  // Deduplicate recent debrief events by kind (most recent 3 distinct cues)
  const uniqueDebriefKinds: DiegeticEventKind[] = [];
  for (let i = recentDiegeticEvents.length - 1; i >= 0; i -= 1) {
    const k = recentDiegeticEvents[i].kind;
    if (!uniqueDebriefKinds.includes(k)) {
      uniqueDebriefKinds.push(k);
      if (uniqueDebriefKinds.length >= 3) break;
    }
  }

  const renderModeHint = () => {
    if (interactionMode === 'grab') {
      if (grabStatus.heldFuelId) {
        return 'Click in pit to place · Right-click cycles posture · Scroll rotates (or lifts in Roast)';
      }
      return 'Click stick to move · Click +Fuel to add · Right-drag to orbit · Scroll to zoom';
    }
    if (interactionMode === 'matchstick') {
      if (matchstick.active) {
        return `Match lit (${matchstick.tiltDeg}°) — Hold underneath tinder · Scroll: tilt · Right-click: snuff`;
      }
      return 'Short drag to strike match · Right-drag to orbit';
    }
    if (interactionMode === 'airflow') {
      return `Hold Left Mouse to blow (${airflowSpeedMs <= 2.2 ? 'Gentle' : airflowSpeedMs <= 3.5 ? 'Firm' : 'Hard'}) · Right-click or buttons: Gentle / Hard Gust`;
    }
    return 'Click any fuel piece to perform the Scout Snap Test (listen for crisp snap vs. dull bend)';
  };

  return (
    <div className="hud-root" aria-label="Sarimbun Firecraft Controls">
      <header className="hud-topbar">
        <div className="hud-brand">
          <span className="hud-title">Sarimbun Firecraft</span>
          <span className="hud-badge">{weatherPreset.replace('_', ' ')}</span>
        </div>

        <div className="hud-top-actions">
          <PerfToggle />
          <ThermalInspectorToggle />
          <button
            type="button"
            className={`hud-chip ${showDebriefLens ? 'hud-chip--active' : ''}`}
            onClick={toggleDebriefLens}
            title="Optional Productive Failure debrief (off by default)"
          >
            Why did it die?
          </button>
          <div className="hud-panel" style={{ padding: 3 }} role="group" aria-label="Time Scale">
            {TIME_SCALES.map((scale) => (
              <button
                key={scale}
                type="button"
                className={`hud-mini-btn ${timeScale === scale ? 'hud-mini-btn--active' : ''}`}
                onClick={() => setTimeScale(scale)}
              >
                {scale}×
              </button>
            ))}
          </div>
          <div className="hud-panel" style={{ padding: 3 }} role="group" aria-label="Fire Lay Preset">
            {LAY_PRESETS.map((p) => (
              <button
                key={p.id}
                type="button"
                className={`hud-mini-btn ${layPreset === p.id ? 'hud-mini-btn--active' : ''}`}
                onClick={() => loadLayPreset(p.id)}
              >
                {p.label}
              </button>
            ))}
          </div>
          <button
            type="button"
            className={`hud-chip ${!muted ? 'hud-chip--active' : ''}`}
            onClick={() => {
              const next = !muted;
              setMuted(next);
              setFireAudioMuted(next);
            }}
            title="Toggle procedural crackling campfire soundscape"
          >
            {muted ? 'Audio: OFF' : 'Audio: ON'}
          </button>
          <button type="button" className="hud-chip" onClick={() => setStage('lobby')}>
            Lobby
          </button>
        </div>
      </header>

      <ThermalInspectorPanel />

      {showDebriefLens ? (
        <aside className="debrief-card" aria-label="Firecraft Debrief">
          <div className="debrief-card__header">
            <span>Scout Debrief Lens</span>
            <button type="button" className="hud-mini-btn" onClick={toggleDebriefLens}>
              Close
            </button>
          </div>
          {uniqueDebriefKinds.length === 0 ? (
            <p className="debrief-card__empty">
              No fire-failure cues observed yet. Strike a match and tuck it underneath the tinder
              nest — steam, scorching, smothering, or blowouts will be explained here.
            </p>
          ) : (
            <ul className="debrief-card__list">
              {uniqueDebriefKinds.map((kind) => (
                <li key={kind}>
                  <strong>{DEBRIEF_COPY[kind].title}:</strong> {DEBRIEF_COPY[kind].body}
                </li>
              ))}
            </ul>
          )}
        </aside>
      ) : null}

      {snapToast ? (
        <div
          key={snapToast.id}
          role="status"
          className={`snap-toast ${
            snapToast.isDry ? 'snap-toast--dry' : 'snap-toast--damp'
          }`}
        >
          <span className="snap-toast__dot" />
          <span className="snap-toast__msg">{snapToast.message}</span>
        </div>
      ) : null}

      <footer className="hud-dock">
        <div className="hud-panel hud-modes" role="group" aria-label="Interaction Mode">
          {MODES.map((mode) => (
            <button
              key={mode.id}
              type="button"
              className={`hud-btn ${interactionMode === mode.id ? 'hud-btn--active' : ''}`}
              onClick={() => setMode(mode.id)}
            >
              {mode.label}
            </button>
          ))}
        </div>

        <div className="hud-panel hud-place-bar">
          {interactionMode === 'grab' && !grabStatus.heldFuelId ? (
            <div className="hud-presets" role="group" aria-label="Add Fuel">
              {FUEL_ORDER.map((id) => {
                const spec = FUEL_CATALOG[id];
                return (
                  <button
                    key={id}
                    type="button"
                    className="fuel-btn"
                    onClick={() => spawnAndGrabFuel(id)}
                    title={`Spawn and carry ${spec.label}`}
                  >
                    <span
                      className="fuel-swatch"
                      style={{ backgroundColor: spec.proxyColor }}
                    />
                    + {spec.shortLabel}
                  </button>
                );
              })}
            </div>
          ) : null}

          {interactionMode === 'grab' && grabStatus.heldFuelId ? (
            <div className="hud-presets" role="group" aria-label="Held Stick Controls">
              <div className="hud-presets" role="group" aria-label="Posture">
                {POSTURES.map((p) => (
                  <button
                    key={p.id}
                    type="button"
                    className={`hud-mini-btn ${grabStatus.posture === p.id ? 'hud-mini-btn--active' : ''}`}
                    onClick={() => setGrabPosture(p.id)}
                  >
                    {p.label}
                  </button>
                ))}
              </div>
              <button
                type="button"
                className="hud-mini-btn hud-chip--danger"
                onClick={() => removeFuelItem(grabStatus.heldFuelId!)}
              >
                ✕ Remove Piece
              </button>
            </div>
          ) : null}

          {interactionMode === 'matchstick' ? (
            <div className="hud-presets">
              <span className="hud-hint">Matches: {matchstick.remainingMatchesInBox}</span>
              <button type="button" className="hud-mini-btn" onClick={refillMatchbox}>
                Fresh Box
              </button>
            </div>
          ) : null}

          {interactionMode === 'airflow' ? (
            <div className="hud-presets">
              <button
                type="button"
                className={`hud-mini-btn ${airflowSpeedMs <= 2.2 ? 'hud-mini-btn--active' : ''}`}
                onClick={() => setAirflowSpeedMs(1.4)}
              >
                Gentle
              </button>
              <button
                type="button"
                className={`hud-mini-btn ${airflowSpeedMs >= 4.0 ? 'hud-mini-btn--active' : ''}`}
                onClick={() => setAirflowSpeedMs(5.2)}
              >
                Hard Gust
              </button>
            </div>
          ) : null}

          <span className="hud-hint">{renderModeHint()}</span>
        </div>
      </footer>
    </div>
  );
};
