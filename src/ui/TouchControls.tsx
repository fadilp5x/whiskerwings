import { useEffect, useRef, useState, type PointerEvent as PE } from "react";
import {
  touchDetected,
  type TouchInput,
  type TouchPolicy,
  type PadControl,
} from "../game/touch";
import type { Activity } from "../game/Game";

export function TouchControls({
  input,
  policy,
  activity,
  throttle,
}: {
  input: TouchInput;
  policy: TouchPolicy;
  activity: Activity;
  throttle: number;
}) {
  const root = useRef<HTMLDivElement>(null),
    zone = useRef<HTMLDivElement>(null),
    base = useRef<HTMLDivElement>(null),
    knob = useRef<HTMLElement>(null),
    origin = useRef({ x: 0, y: 0 });
  const [hardware, setHardware] = useState(touchDetected),
    [dismissed, setDismissed] = useState(() => {
      try {
        return sessionStorage.getItem("island-orientation") === "1";
      } catch {
        return false;
      }
    });
  const enabled = policy === "on" || (policy === "auto" && hardware);
  useEffect(() => {
    const q = matchMedia("(pointer: coarse)"),
      change = () => setHardware(touchDetected());
    q.addEventListener("change", change);
    return () => q.removeEventListener("change", change);
  }, []);
  useEffect(() => {
    const el = root.current;
    const clear = () => {
      input.clear();
      base.current?.removeAttribute("style");
      knob.current?.removeAttribute("style");
      el?.querySelectorAll(".held").forEach((b) => b.classList.remove("held"));
    };
    const guard = (e: TouchEvent) => {
      if ((e.target as Element)?.closest?.("[data-pad]")) e.preventDefault();
    };
    el?.addEventListener("touchstart", guard, { passive: false });
    el?.addEventListener("touchmove", guard, { passive: false });
    window.addEventListener("blur", clear);
    window.addEventListener("resize", clear);
    return () => {
      clear();
      el?.removeEventListener("touchstart", guard);
      el?.removeEventListener("touchmove", guard);
      window.removeEventListener("blur", clear);
      window.removeEventListener("resize", clear);
    };
  }, [enabled, activity, input]);
  if (!enabled) return null;
  function move(e: PE<HTMLElement>) {
    const kind = input.owners.get(e.pointerId);
    if (!kind) return;
    e.preventDefault();
    if (kind === "stick") {
      const dx = e.clientX - origin.current.x,
        dy = e.clientY - origin.current.y;
      input.move(dx, dy);
      const k = Math.min(1, 38 / (Math.hypot(dx, dy) || 1));
      knob.current!.style.translate = dx * k + "px " + dy * k + "px";
    } else if (kind === "throttle") {
      const r = e.currentTarget.getBoundingClientRect();
      input.throttle = Math.max(
        0,
        Math.min(1, 1 - (e.clientY - r.top - 8) / (r.height - 16)),
      );
    }
  }
  function handlers(kind: PadControl) {
    const finish = (e: PE<HTMLElement>) => {
      if (input.owners.get(e.pointerId) !== kind) return;
      input.end(e.pointerId, e.type === "pointerup");
      e.currentTarget.classList.remove("held");
      if (kind === "stick") {
        base.current?.removeAttribute("style");
        knob.current?.removeAttribute("style");
      }
    };
    return {
      onPointerDown: (e: PE<HTMLElement>) => {
        if (e.button !== 0 || !input.begin(e.pointerId, kind)) return;
        e.preventDefault();
        e.currentTarget.setPointerCapture(e.pointerId);
        e.currentTarget.classList.add("held");
        if (kind === "stick") {
          const r = zone.current!.getBoundingClientRect();
          origin.current = { x: e.clientX, y: e.clientY };
          Object.assign(base.current!.style, {
            left: e.clientX - r.left + "px",
            top: e.clientY - r.top + "px",
            bottom: "auto",
          });
        }
        move(e);
      },
      onPointerMove: move,
      onLostPointerCapture: finish,
      onPointerUp: finish,
      onPointerCancel: finish,
    };
  }
  return (
    <div className="flight-pad" ref={root} aria-label="Touch controls">
      <div
        className="stick-zone"
        data-pad="stick"
        ref={zone}
        {...handlers("stick")}
      >
        <div className="stick-base" ref={base}>
          <span />
          <b ref={knob} />
        </div>
      </div>
      <div
        className="rail"
        data-pad="throttle"
        aria-label="Throttle"
        role="slider"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={Math.round(throttle * 100)}
        tabIndex={0}
        onKeyDown={(e) => {
          if (["ArrowUp", "ArrowDown"].includes(e.key)) {
            e.stopPropagation();
            e.preventDefault();
            input.throttle = Math.max(
              0,
              Math.min(1, throttle + (e.key === "ArrowUp" ? 0.05 : -0.05)),
            );
          }
        }}
        {...handlers("throttle")}
      >
        <small>THR</small>
        <i style={{ height: throttle * 100 + "%" }} />
      </div>
      <div className="action-arc">
        {(
          [
            "boost",
            "vehicle",
            "treat",
            ...(activity === "patrol" || activity === "war" ? ["fire", "rocket"] : []),
          ] as PadControl[]
        ).map((type) => (
          <button
            key={type}
            data-pad={type}
            className={"pad-" + type}
            {...handlers(type)}
          >
            {
              (
                {
                  boost: "Boost",
                  vehicle: activity === "road" ? "Plane" : "Car",
                  treat: activity === "road" ? "Horn" : activity === "war" ? "Bomb" : "Treat / Meow",
                  fire: "Fire",
                  rocket: "Rocket",
                } as Record<string, string>
              )[type]
            }
          </button>
        ))}
      </div>
      {!dismissed && (
        <button
          className="rotate-tip"
          onClick={() => {
            setDismissed(true);
            try {
              sessionStorage.setItem("island-orientation", "1");
            } catch {}
          }}
        >
          Rotate to landscape for more room <b>×</b>
        </button>
      )}
    </div>
  );
}
