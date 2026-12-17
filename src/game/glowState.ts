/** Shared glow strength read by every halo/flare sprite. 0 = off, 1 = soft sprite glow, <1 when real bloom is on. */
export const glowState = { k: 1 };
export type GlowMode = "off" | "soft" | "bloom";
