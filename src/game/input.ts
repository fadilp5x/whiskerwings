import { TouchInput } from "./touch";
const GAME_KEYS = new Set([
  "Space",
  "ArrowUp",
  "ArrowDown",
  "ArrowLeft",
  "ArrowRight",
  "Tab",
  "ShiftLeft",
  "ShiftRight",
  "ControlLeft",
  "ControlRight",
]);

export class Input {
  touch = new TouchInput();
  suppressRudder = false;
  down = new Set<string>();
  private pressedSet = new Set<string>();
  dragDX = 0;
  dragDY = 0;
  dragging = false;
  wheel = 0;
  private last = { x: 0, y: 0 };
  enabled = true;
  private cleanup: (() => void)[] = [];

  constructor(el: HTMLElement) {
    const kd = (e: KeyboardEvent) => {
      if (
        !this.enabled ||
        (e.target instanceof Element &&
          e.target.closest(
            "[data-flight-ui], input, select, textarea, [contenteditable=true]",
          ))
      )
        return;
      if (GAME_KEYS.has(e.code)) e.preventDefault();
      if (!e.repeat) this.pressedSet.add(e.code);
      this.down.add(e.code);
    };
    const ku = (e: KeyboardEvent) => {
      this.down.delete(e.code);
      if (e.code === "KeyE") this.suppressRudder = false;
    };
    const blur = () => {
      this.clear();
      this.dragging = false;
    };
    const md = (e: MouseEvent) => {
      if (!this.enabled) return;
      el.focus({ preventScroll: true });
      if (e.button === 0) this.down.add("MouseFire");
      if (e.button === 2) this.pressedSet.add("Rocket");
      this.dragging = true;
      this.last = { x: e.clientX, y: e.clientY };
    };
    const mm = (e: MouseEvent) => {
      if (!this.dragging) return;
      this.dragDX += e.clientX - this.last.x;
      this.dragDY += e.clientY - this.last.y;
      this.last = { x: e.clientX, y: e.clientY };
    };
    const mu = () => {
      this.dragging = false;
      this.down.delete("MouseFire");
    };
    const wh = (e: WheelEvent) => {
      if (!this.enabled) return;
      this.wheel += Math.sign(e.deltaY);
    };
    const ctx = (e: Event) => e.preventDefault();
    window.addEventListener("keydown", kd);
    window.addEventListener("keyup", ku);
    window.addEventListener("blur", blur);
    el.addEventListener("mousedown", md);
    window.addEventListener("mousemove", mm);
    window.addEventListener("mouseup", mu);
    el.addEventListener("wheel", wh, { passive: true });
    el.addEventListener("contextmenu", ctx);
    this.cleanup.push(
      () => window.removeEventListener("keydown", kd),
      () => window.removeEventListener("keyup", ku),
      () => window.removeEventListener("blur", blur),
      () => el.removeEventListener("mousedown", md),
      () => window.removeEventListener("mousemove", mm),
      () => window.removeEventListener("mouseup", mu),
      () => el.removeEventListener("wheel", wh),
      () => el.removeEventListener("contextmenu", ctx),
    );
  }

  clear() {
    this.down.clear();
    this.pressedSet.clear();
    this.touch.clear();
    this.dragging = false;
    this.dragDX = this.dragDY = this.wheel = 0;
    this.suppressRudder = false;
  }
  pad() {
    try {
      return (
        Array.from(navigator.getGamepads?.() || []).find(
          (p) => p?.mapping === "standard",
        ) || null
      );
    } catch {
      return null;
    }
  }
  isDown(...codes: string[]) {
    return codes.some((c) => this.down.has(c));
  }
  /** True once per key press. */
  pressed(...codes: string[]) {
    let r = false;
    for (const c of codes) if (this.pressedSet.has(c)) r = true;
    return r;
  }
  axis(neg: string[], pos: string[]) {
    return (this.isDown(...pos) ? 1 : 0) - (this.isDown(...neg) ? 1 : 0);
  }
  endFrame() {
    this.pressedSet.clear();
    this.dragDX = 0;
    this.dragDY = 0;
    this.wheel = 0;
  }
  dispose() {
    this.cleanup.forEach((f) => f());
  }
}
