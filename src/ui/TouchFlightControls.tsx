import { useEffect, useRef, type PointerEvent } from 'react';
import { resetTouchFlightAxes, setTouchFlightAxes, setTouchLevel } from '@/simulation/flight-input';
import './touch-flight-controls.css';

type StickKind = 'flight' | 'throttle';

function VirtualStick({ kind, label }: { kind: StickKind; label: string }) {
  const pointer = useRef<number | null>(null);
  const update = (event: PointerEvent<HTMLDivElement>) => {
    const rect = event.currentTarget.getBoundingClientRect();
    const radius = Math.max(1, Math.min(rect.width, rect.height) * 0.38);
    const x = Math.max(-1, Math.min(1, (event.clientX - (rect.left + rect.width / 2)) / radius));
    const y = Math.max(-1, Math.min(1, (rect.top + rect.height / 2 - event.clientY) / radius));
    if (kind === 'flight') {
      setTouchFlightAxes({ rollAxis: x, pitchAxis: y });
    } else {
      setTouchFlightAxes({ rudderAxis: x, throttleAxis: y });
    }
    const knob = event.currentTarget.querySelector<HTMLElement>('.tf-virtual-stick__knob');
    if (knob) knob.style.transform = `translate(${x * 38}px, ${-y * 38}px)`;
  };
  const release = (event: React.PointerEvent<HTMLDivElement>) => {
    if (pointer.current !== event.pointerId) return;
    pointer.current = null;
    try {
      event.currentTarget.releasePointerCapture(event.pointerId);
    } catch {
      // Capture may already be released.
    }
    if (kind === 'flight') setTouchFlightAxes({ rollAxis: 0, pitchAxis: 0 });
    else setTouchFlightAxes({ rudderAxis: 0, throttleAxis: 0 });
    const knob = event.currentTarget.querySelector<HTMLElement>('.tf-virtual-stick__knob');
    if (knob) knob.style.transform = 'translate(0, 0)';
  };
  return (
    <div
      className="tf-virtual-stick"
      role="group"
      aria-label={label}
      onPointerDown={(event) => {
        if (pointer.current !== null) return;
        pointer.current = event.pointerId;
        event.currentTarget.setPointerCapture(event.pointerId);
        update(event);
      }}
      onPointerMove={(event) => {
        if (pointer.current === event.pointerId) update(event);
      }}
      onPointerUp={release}
      onPointerCancel={release}
      onLostPointerCapture={release}
    >
      <span className="tf-virtual-stick__label">{label}</span>
      <span className="tf-virtual-stick__axis tf-virtual-stick__axis--h" />
      <span className="tf-virtual-stick__axis tf-virtual-stick__axis--v" />
      <span className="tf-virtual-stick__knob" />
    </div>
  );
}

export function TouchFlightControls() {
  useEffect(() => () => resetTouchFlightAxes(), []);
  return (
    <div className="tf-touch-flight-controls" aria-label="Touch flight controls">
      <VirtualStick kind="flight" label="PITCH · ROLL" />
      <button
        type="button"
        className="tf-touch-level"
        aria-label="Level aircraft"
        onPointerDown={(event) => {
          event.preventDefault();
          event.currentTarget.setPointerCapture(event.pointerId);
          setTouchLevel(true);
        }}
        onPointerUp={() => setTouchLevel(false)}
        onPointerCancel={() => setTouchLevel(false)}
        onLostPointerCapture={() => setTouchLevel(false)}
        onContextMenu={(event) => event.preventDefault()}
      >
        LEVEL
      </button>
      <VirtualStick kind="throttle" label="YAW · THROTTLE" />
    </div>
  );
}
