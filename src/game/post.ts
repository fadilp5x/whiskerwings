import * as THREE from "three";
import { EffectComposer } from "three/examples/jsm/postprocessing/EffectComposer.js";
import { RenderPass } from "three/examples/jsm/postprocessing/RenderPass.js";
import { UnrealBloomPass } from "three/examples/jsm/postprocessing/UnrealBloomPass.js";
import { OutputPass } from "three/examples/jsm/postprocessing/OutputPass.js";
import type { GlowMode } from "./glowState";

/**
 * Screen-space finish for the low-poly look. The renderer does the heavy lifting (Neutral tone mapping keeps the
 * stylised palette instead of the washed-out ACES curve); this adds a soft vignette and a time-of-day colour wash
 * as a single CSS overlay, so it costs no extra GPU passes and cannot break photo mode or the reflection pass.
 */
export class Post {
  private el: HTMLDivElement;
  private enabled = true;
  private quality: "low" | "medium" | "high" = "medium";
  private glowMode: GlowMode = "soft";
  private composer: EffectComposer | null = null;
  private streaks: HTMLDivElement;
  private reduceMotion = typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;

  constructor(
    private renderer: THREE.WebGLRenderer,
    private scene: THREE.Scene,
    private camera: THREE.Camera,
  ) {
    this.el = document.createElement("div");
    this.el.setAttribute("aria-hidden", "true");
    Object.assign(this.el.style, {
      position: "fixed",
      inset: "0",
      pointerEvents: "none",
      zIndex: "1",
      mixBlendMode: "multiply",
      transition: "opacity .6s",
    } as CSSStyleDeclaration);
    const parent = renderer.domElement.parentElement ?? document.body;
    parent.appendChild(this.el);
    // speed streaks: faint radial lines that only live at the screen edge (centre, plane, rings and HUD stay clean)
    this.streaks = document.createElement("div");
    this.streaks.setAttribute("aria-hidden", "true");
    const line = (period: number, w: number, a: number) =>
      `repeating-conic-gradient(from ${period * 0.37}deg at 50% 52%, rgba(255,255,255,0) 0deg, rgba(255,255,255,${a}) ${w}deg, rgba(255,255,255,0) ${w * 2}deg, rgba(255,255,255,0) ${period}deg)`;
    Object.assign(this.streaks.style, {
      position: "fixed",
      inset: "0",
      pointerEvents: "none",
      zIndex: "1",
      opacity: "0",
      mixBlendMode: "screen",
      background: `${line(4.7, 0.35, 0.55)}, ${line(7.3, 0.25, 0.4)}, ${line(3.1, 0.2, 0.3)}`,
      WebkitMaskImage: "radial-gradient(ellipse at 50% 52%, transparent 46%, rgba(0,0,0,0.55) 72%, black 100%)",
      maskImage: "radial-gradient(ellipse at 50% 52%, transparent 46%, rgba(0,0,0,0.55) 72%, black 100%)",
    } as unknown as CSSStyleDeclaration);
    parent.appendChild(this.streaks);
  }

  configure(quality: "low" | "medium" | "high", _touch: boolean) {
    this.quality = quality;
    this.enabled = quality !== "low";
    this.el.style.opacity = this.enabled ? "1" : "0";
  }

  /** night/golden/storm are 0..1; warmer at golden hour, cooler and moodier at night */
  setMood(night: number, golden: number, storm: number) {
    if (!this.enabled) return;
    const v = 0.22 + 0.12 * night + 0.1 * storm;
    const wash = golden > 0.05 ? `rgba(255,${Math.round(236 - 20 * golden)},${Math.round(214 - 50 * golden)},1)` : night > 0.3 ? "rgba(214,224,255,1)" : "rgba(255,255,255,1)";
    const bg = `radial-gradient(ellipse at 50% 46%, ${wash} 55%, rgba(${Math.round(255 * (1 - v))},${Math.round(255 * (1 - v))},${Math.round(255 * (1 - v * 0.9))},1) 100%)`;
    if (bg !== this.el.dataset.bg) {
      this.el.dataset.bg = bg;
      this.el.style.background = bg;
    }
  }

  /** 0..1 airspeed excitement; invisible at scenic speeds, gentle in a dive/boost, never on Low or with reduced motion */
  setSpeed(k: number) {
    const on = this.quality !== "low" && !this.reduceMotion;
    const v = on ? Math.min(0.2, k * 0.2) : 0;
    const cur = parseFloat(this.streaks.style.opacity || "0");
    const next = cur + (v - cur) * 0.12; // ease so it never pops
    this.streaks.style.opacity = next < 0.004 ? "0" : next.toFixed(3);
  }

  setGlow(m: GlowMode) {
    this.glowMode = m;
  }

  setSize(w: number, h: number, pr: number) {
    this.composer?.setPixelRatio(pr);
    this.composer?.setSize(w, h);
  }

  /** Experimental real bloom (EffectComposer). Only runs when chosen in Settings, never on Low. */
  private ensureComposer() {
    if (this.composer) return;
    const size = this.renderer.getSize(new THREE.Vector2());
    const rt = new THREE.WebGLRenderTarget(size.x, size.y, { type: THREE.HalfFloatType, samples: 4 });
    this.composer = new EffectComposer(this.renderer, rt);
    this.composer.setPixelRatio(this.renderer.getPixelRatio());
    this.composer.addPass(new RenderPass(this.scene, this.camera));
    this.composer.addPass(new UnrealBloomPass(new THREE.Vector2(size.x, size.y), 0.35, 0.6, 0.92));
    this.composer.addPass(new OutputPass());
  }

  render(_dt: number) {
    const forced = new URLSearchParams(location.search).get("bloom") === "1";
    if ((this.glowMode === "bloom" || forced) && this.quality !== "low") {
      this.ensureComposer();
      this.composer!.render();
      return;
    }
    this.renderer.render(this.scene, this.camera);
  }

  dispose() {
    this.composer?.dispose();
    this.el.remove();
  }
}
