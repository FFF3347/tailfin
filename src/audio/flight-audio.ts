import type { AircraftActionSound } from '@/gameplay/aircraft-action';
import { createAirdropSound } from './airdrop';
import { createLaunchSound } from './launch';
import { listenerMix } from './listener-mix';
import type { SoundscapeLike } from '@engine/core/viewport-controls';
import type {
  AircraftId,
  CameraMode,
  FlightAudioHandle,
  FlightTelemetry,
  RadioStationId,
  RadioStatus,
} from '@/contracts';
import { createCabinRadio, type CabinRadioController } from './cabin-radio';
import {
  createAudioGraph,
  disposeAudioGraph,
  prepareEngineAudio,
  MASTER_VOLUME,
  PARAM_UPDATE_INTERVAL_SEC,
  updateAudioGraphParams,
  type AudioGraph,
} from './engine-synth';

import { playThunderBurst, SPEED_OF_SOUND_MPS } from './thunder';
import { createStudio } from './studio';
import { primedAudioContext } from './audio-unlock';
import { createAudioLifecycle } from './audio-lifecycle';
export type { CabinRadioController };

export interface FlightAudioController extends FlightAudioHandle {
  readonly muted: boolean;
  setRadioStation(id: RadioStationId): void;
  setEffectsVolume(value: number): void;
  setRadioVolume(volume: number): void;
  getRadioState(): RadioStatus;
  toggleMute(): Promise<boolean>;
  subscribe(listener: () => void): () => void;
}

function clamp(v: number, min: number, max: number): number {
  return v < min ? min : v > max ? max : v;
}

export function createFlightAudio(): FlightAudioController {
  let prepared = prepareEngineAudio();
  let graph: AudioGraph | null = null;
  let airdrop: ReturnType<typeof createAirdropSound> | undefined;
  let launch: ReturnType<typeof createLaunchSound> | undefined;
  let _muted = false;
  let effectsVolume = 0.68;

  let paused = false;
  let lifecycleSuspended = false;
  let mixTarget = -1;
  function updateMix() {
    if (!graph || disposed) return;
    const station = radio.getRadioState();
    const duck = station.state === 'playing' ? 1 - station.volume * 0.93 : 1;
    const goal =
      _muted || lifecycleSuspended
        ? 0
        : MASTER_VOLUME * effectsVolume * duck * (paused ? 0.24 : 1);
    if (goal === mixTarget) return;
    mixTarget = goal;
    const gain = graph.masterGain.gain;
    const now = graph.ctx.currentTime;
    gain.cancelScheduledValues(now);
    gain.setTargetAtTime(goal, now, goal === 0 ? 0.032 : 0.128);
  }
  function setEffectsVolume(value: number) {
    if (Number.isFinite(value)) effectsVolume = clamp(value, 0, 1);
    updateMix();
  }
  let _unlocked = false;
  let disposed = false;
  let lastUpdate = -1;
  let lastAircraft: AircraftId | null = null;
  let stallPhase = 0;

  const listeners = new Set<() => void>();
  const pending: { delay: number; proximity: number; pan: number }[] = [];
  const clearThunder = () => {
    pending.length = 0;
  };

  function emit(): void {
    updateMix();
    for (const listener of listeners) {
      listener();
    }
  }

  const radio = createCabinRadio(
    () => _muted,
    emit,
    () => {
      const bus = ensureGraph();
      return bus ? createStudio(bus.ctx, bus.output, bus.pinkBuffer) : null;
    },
  );

  // Leaving the page must silence the reactor definitively: gain to
  // zero now, radio/studio stopped, and the AudioContext CLOSED — a
  // merely suspended context was observed staying alive in the
  // background, reactor audible over other apps. There is deliberately
  // NO automatic resume on return: the graph is rebuilt only on the
  // pilot's next gesture (unlockInternal), so a backgrounded or
  // restored page can never restart audio by itself.
  function closeForLifecycle(): void {
    lifecycleSuspended = true;
    clearThunder();
    radio.suspend();
    const ctx = graph?.ctx ?? prepared?.ctx;
    if (graph) {
      const now = graph.ctx.currentTime;
      graph.masterGain.gain.cancelScheduledValues(now);
      graph.masterGain.gain.setValueAtTime(0, now);
      mixTarget = -1;
    }
    _unlocked = false;
    if (ctx && ctx.state !== 'closed') void ctx.close().catch(() => {});
  }
  const lifecycle = createAudioLifecycle({
    suspend: closeForLifecycle,
    resume: () => {},
    canResume: () => false,
  });
  const onVisibilityChange = () =>
    lifecycle.handle(document.visibilityState === 'hidden' ? 'hidden' : 'visible');
  const onPageHide = () => lifecycle.handle('pagehide');
  const onPageShow = () => lifecycle.handle('pageshow');
  const onBlur = () => lifecycle.handle('blur');
  const onFocus = () => lifecycle.handle('focus');
  if (typeof window !== 'undefined' && typeof document !== 'undefined') {
    document.addEventListener('visibilitychange', onVisibilityChange);
    window.addEventListener('pagehide', onPageHide);
    window.addEventListener('pageshow', onPageShow);
    window.addEventListener('blur', onBlur);
    window.addEventListener('focus', onFocus);
  }

  function ensureGraph(): AudioGraph | null {
    if (disposed) return null;
    if (graph) return graph;
    graph = createAudioGraph(prepared ?? prepareEngineAudio());
    prepared = null;
    return graph;
  }

  async function unlockInternal(): Promise<boolean> {
    if (disposed) return false;
    // Never (re)start audio while the page is hidden, whatever called us.
    if (typeof document !== 'undefined' && document.visibilityState === 'hidden')
      return false;
    if (graph && graph.ctx.state === 'closed') {
      // Context was closed on page leave: drop the dead graph (its
      // sources can never sound again) and rebuild exactly one fresh
      // graph on this gesture. No duplicate sources, no ghost resume.
      try {
        airdrop?.dispose();
      } catch {
        // Already dead with its context.
      }
      try {
        launch?.dispose();
      } catch {
        // Already dead with its context.
      }
      airdrop = undefined;
      launch = undefined;
      radio.resetStudio();
      graph = null;
      prepared = prepareEngineAudio();
    } else if (!graph && prepared?.ctx.state === 'closed') {
      prepared = prepareEngineAudio();
    }
    const g = ensureGraph();
    if (!g) return false;
    try {
      await g.ctx.resume();
      if (disposed) return false;
      const wasUnlocked = _unlocked;
      const wasSuspended = lifecycleSuspended;
      _unlocked = g.ctx.state === 'running';
      if (_unlocked) {
        // Gesture-driven resume after a lifecycle suspend: restore the
        // mix (gain was forced to zero) and the radio exactly once.
        lifecycleSuspended = false;
        mixTarget = -1;
        if (wasSuspended) radio.resume();
        if (!wasUnlocked || wasSuspended) {
          setEffectsVolume(effectsVolume);
          emit();
        }
      }
      return _unlocked;
    } catch {
      return false;
    }
  }

  function unlock(): void {
    void unlockInternal();
  }

  function setMuted(muted: boolean): void {
    if (disposed || _muted === muted) return;
    _muted = muted;

    if (!muted) unlock();
    else clearThunder();
    radio.syncMuteAndPlayback(_muted);
    emit();
  }

  async function toggleMute(): Promise<boolean> {
    if (disposed) return true;
    if (_muted && !(await unlockInternal())) return _muted;
    setMuted(!_muted);
    return _muted;
  }

  function triggerThunder(distanceMeters = 1200, pan = 0) {
    if (disposed || _muted || !graph || graph.ctx.state !== 'running') return;
    const distance = clamp(distanceMeters, 180, 5000);
    pending.push({
      delay: distance / SPEED_OF_SOUND_MPS,
      proximity: 1 / (1 + (distance / 2400) ** 2),
      pan,
    });
  }

  function update(
    dt: number,
    telemetry: FlightTelemetry,
    cameraMode: CameraMode,
    rainIntensity: number,
    aircraft: AircraftId | null,
    front: number,
    selectedFlaps: number,
    action?: AircraftActionSound,
  ): void {
    if (disposed || _muted || lifecycleSuspended || !graph || graph.ctx.state !== 'running')
      return;

    const proximity = action ? 1 / Math.hypot(1, Math.max(0, action.distanceM - 66) / 106) : 1;
    const mix = listenerMix(aircraft, cameraMode, telemetry, rainIntensity, front, proximity);
    if (action?.kind === 'airdrop') {
      airdrop ??= createAirdropSound(graph);
      airdrop.update(action, mix.cabin, dt === 0);
    } else if (airdrop) {
      airdrop.dispose();
      airdrop = undefined;
    }
    if (action?.kind === 'launch') {
      launch ??= createLaunchSound(graph);
      launch.update(action, mix.cabin, dt === 0);
    } else if (launch) {
      launch.dispose();
      launch = undefined;
    }
    for (let i = pending.length - 1; i >= 0; i--) {
      const sound = pending[i]!;
      sound.delay -= dt;
      if (sound.delay <= 0) {
        playThunderBurst(graph, sound.proximity, sound.pan, mix.cabin);
        pending.splice(i, 1);
      }
    }
    stallPhase += Math.max(0, dt) * 4.5;
    const now = graph.ctx.currentTime;
    if (aircraft === lastAircraft && now - lastUpdate < PARAM_UPDATE_INTERVAL_SEC) return;
    lastAircraft = aircraft;
    lastUpdate = now;
    if (paused !== (dt === 0)) {
      paused = dt === 0;
      updateMix();
    }
    updateAudioGraphParams(graph, telemetry, mix, stallPhase, selectedFlaps);
  }

  function subscribe(listener: () => void): () => void {
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  }

  function dispose(): void {
    if (disposed) return;
    disposed = true;
    lifecycle.dispose();
    if (typeof window !== 'undefined' && typeof document !== 'undefined') {
      document.removeEventListener('visibilitychange', onVisibilityChange);
      window.removeEventListener('pagehide', onPageHide);
      window.removeEventListener('pageshow', onPageShow);
      window.removeEventListener('blur', onBlur);
      window.removeEventListener('focus', onFocus);
    }
    // Silence immediately even if graph teardown below is interrupted.
    if (graph) {
      const now = graph.ctx.currentTime;
      graph.masterGain.gain.cancelScheduledValues(now);
      graph.masterGain.gain.setValueAtTime(0, now);
    }
    clearThunder();
    listeners.clear();
    radio.dispose();
    if (prepared) {
      if (prepared.ctx !== primedAudioContext())
        void prepared.ctx.close().catch(() => {});
      prepared = null;
    }

    if (graph) {
      airdrop?.dispose();
      launch?.dispose();
      disposeAudioGraph(graph);
      graph = null;
    }
    _unlocked = false;
  }

  const controller: FlightAudioController & SoundscapeLike = {
    get isUnlocked() {
      return _unlocked;
    },
    get muted() {
      return _muted;
    },
    setMuted,
    setEffectsVolume,
    toggleMute,
    subscribe,
    unlock,
    triggerThunder,
    clearThunder,
    setRadioStation: radio.setRadioStation,
    setRadioVolume: radio.setRadioVolume,
    getRadioState: radio.getRadioState,
    update,
    dispose,
  };

  return controller;
}
