export type TouchPolicy = "auto" | "on" | "off";
let coarsePointer: MediaQueryList | undefined;
export const touchDetected = () =>
  (coarsePointer ??= matchMedia("(pointer: coarse)")).matches || navigator.maxTouchPoints > 0;
export type PadControl =
  "stick" | "throttle" | "boost" | "fire" | "rocket" | "vehicle" | "treat";
export class TouchInput {
  owners = new Map<number, PadControl>();
  x = 0;
  y = 0;
  boost = false;
  fire = false;
  throttle: number | null = null;
  private taps = new Set<string>();
  private hold: ReturnType<typeof setTimeout> | undefined;
  private long = false;
  begin(id: number, type: PadControl) {
    if (this.owners.has(id) || [...this.owners.values()].includes(type))
      return false;
    this.owners.set(id, type);
    if (type === "fire" || type === "boost") this[type] = true;
    if (type === "rocket") this.taps.add("rocket");
    if (type === "treat") {
      this.long = false;
      this.hold = setTimeout(() => {
        this.long = true;
        this.taps.add("meow");
      }, 430);
    }
    return true;
  }
  move(dx: number, dy: number) {
    const length = Math.hypot(dx, dy),
      gain = Math.max(0, Math.min(1, (length / 38 - 0.17) / 0.83));
    this.x = (dx / (length || 1)) * gain;
    this.y = (-dy / (length || 1)) * gain;
  }
  end(id: number, commit: boolean) {
    const type = this.owners.get(id);
    this.owners.delete(id);
    if (type === "stick") this.x = this.y = 0;
    if (type === "fire" || type === "boost") this[type] = false;
    if (type === "vehicle" && commit) this.taps.add(type);
    if (type === "treat") {
      clearTimeout(this.hold);
      if (commit && !this.long) this.taps.add(type);
    }
  }
  take(action: string) {
    return this.taps.delete(action);
  }
  clear() {
    for (const id of this.owners.keys()) this.end(id, false);
    this.throttle = null;
    this.taps.clear();
  }
}
