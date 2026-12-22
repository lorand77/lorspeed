/**
 * Graphics presets (docs/design.md, "Graphics presets"): low for phones, weak laptops and the
 * Xbox, medium for the MacBook and most PCs (60 fps target), high for strong PCs, ultra for
 * gaming PCs.
 */
export type QualityName = 'low' | 'medium' | 'high' | 'ultra';

export type Quality = {
  /** Highest device-pixel ratio drawn (sharpness on high-density screens costs a lot). */
  pixelRatio: number;
  shadows: boolean;
  shadowMapSize: number;
  /** Whether trees, houses, walls and posts cast shadows too, or only the car. */
  sceneryShadows: boolean;
  /**
   * Cascaded shadows to 400 m (environment.ts) instead of the one square round the car; the
   * baked shadows (bakedShadows.ts) fill in beyond either.
   */
  cascades: boolean;
  /** Distance up to which olive trees and vine rows are drawn in full detail, m (Infinity: everywhere). */
  detailRange: number;
  /** Distance up to which grass tufts are drawn, m, and how many per road point and side. */
  tuftRange: number;
  tuftsPerSide: number;
  /**
   * Smoothed edges (antialiasing: each pixel kept 4 times and averaged). Costs memory and time;
   * set when the page starts (the browser decides it once), so a change applies after a reload.
   */
  antialias: boolean;
  /** Half the tyre smoke, and smaller puffs close up (smoke covers many pixels). */
  lightSmoke: boolean;
};

export const QUALITY: Record<QualityName, Quality> = {
  low: { pixelRatio: 1, shadows: true, shadowMapSize: 1024, sceneryShadows: false, cascades: false, detailRange: 60, tuftRange: 80, tuftsPerSide: 2, antialias: false, lightSmoke: true },
  medium: { pixelRatio: 1.5, shadows: true, shadowMapSize: 2048, sceneryShadows: true, cascades: false, detailRange: 120, tuftRange: 150, tuftsPerSide: 4, antialias: true, lightSmoke: false },
  high: { pixelRatio: 2, shadows: true, shadowMapSize: 4096, sceneryShadows: true, cascades: false, detailRange: 220, tuftRange: 260, tuftsPerSide: 6, antialias: true, lightSmoke: false },
  ultra: { pixelRatio: 2, shadows: true, shadowMapSize: 4096, sceneryShadows: true, cascades: true, detailRange: 1200, tuftRange: 400, tuftsPerSide: 6, antialias: true, lightSmoke: false },
};

/**
 * The preset a device starts on, before the player picks one. Low on the Xbox: its Edge is an
 * app with little memory and part of the graphics chip, and loses the 3D canvas on Medium
 * (measured with diag.html). The Xbox is known by its graphics driver's name ("SraKmd"); its
 * browser calls itself Windows.
 */
export function startingPreset(graphicsCard: string): QualityName {
  return /SraKmd/i.test(graphicsCard) ? 'low' : 'medium';
}
