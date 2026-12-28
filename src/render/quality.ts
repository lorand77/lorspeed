/**
 * Graphics presets (docs/design.md, "Graphics presets"): low for the Xbox, old tablets and weak
 * laptops, medium for phones, the MacBook and most PCs, high for strong PCs, ultra for gaming
 * PCs.
 */
export type QualityName = 'low' | 'medium' | 'high' | 'ultra';

export type Quality = {
  /** Highest device-pixel ratio drawn (sharpness on high-density screens costs a lot). */
  pixelRatio: number;
  shadowMapSize: number;
  /**
   * Whether trees, houses, walls and posts cast real shadows too, or only the car (whose shadow
   * box is then smaller, so the same map draws it sharper).
   */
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
  /** Monument Valley: a near butte's rings from foot to top, and points round each (a power of two; far ones have half). */
  rockRows: number;
  rockAround: number;
  /** Arches: the size of the triangles of a wall near the road, m (finer on arches and balanced rocks). */
  rockCell: number;
  /** Bryce Canyon: a near spire's rings from foot to tip and points round each, and how far off, m, it becomes a simple one. */
  spire: { rings: number; around: number; range: number };
  /** Bushes tried per road point and side. */
  bushesPerSide: number;
  /**
   * Smoothed edges (antialiasing: each pixel kept 4 times and averaged). Costs memory and time;
   * set when the page starts (the browser decides it once), so a change applies after a reload.
   */
  antialias: boolean;
  /** Half the tyre smoke, and smaller puffs close up (smoke covers many pixels). */
  lightSmoke: boolean;
};

export const QUALITY: Record<QualityName, Quality> = {
  low: { pixelRatio: 1, shadowMapSize: 1024, sceneryShadows: false, cascades: false, detailRange: 60, tuftRange: 80, tuftsPerSide: 2, rockRows: 44, rockAround: 128, rockCell: 2.3, spire: { rings: 18, around: 8, range: 36 }, bushesPerSide: 4, antialias: false, lightSmoke: true },
  medium: { pixelRatio: 1.5, shadowMapSize: 2048, sceneryShadows: true, cascades: false, detailRange: 120, tuftRange: 150, tuftsPerSide: 4, rockRows: 80, rockAround: 256, rockCell: 1.6, spire: { rings: 24, around: 8, range: 72 }, bushesPerSide: 7, antialias: true, lightSmoke: false },
  high: { pixelRatio: 2, shadowMapSize: 4096, sceneryShadows: true, cascades: false, detailRange: 440, tuftRange: 260, tuftsPerSide: 6, rockRows: 130, rockAround: 256, rockCell: 1.2, spire: { rings: 36, around: 12, range: 130 }, bushesPerSide: 10, antialias: true, lightSmoke: false },
  ultra: { pixelRatio: 2, shadowMapSize: 4096, sceneryShadows: true, cascades: true, detailRange: 1200, tuftRange: 260, tuftsPerSide: 6, rockRows: 130, rockAround: 256, rockCell: 1.2, spire: { rings: 36, around: 12, range: 160 }, bushesPerSide: 10, antialias: true, lightSmoke: false },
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
