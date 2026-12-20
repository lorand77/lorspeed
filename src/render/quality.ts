/**
 * Graphics presets (docs/design.md, "Graphics presets"): low for phones and weak laptops,
 * medium for the Xbox Series S and the MacBook (60 fps target), high for strong PCs.
 */
export type QualityName = 'low' | 'medium' | 'high';

export type Quality = {
  /** Highest device-pixel ratio drawn (sharpness on high-density screens costs a lot). */
  pixelRatio: number;
  shadows: boolean;
  shadowMapSize: number;
  /** Whether trees, houses, walls and posts cast shadows too, or only the car. */
  sceneryShadows: boolean;
  /** Distance up to which olive trees and vine rows are drawn in full detail, m. */
  detailRange: number;
  /** Distance up to which grass tufts are drawn, m, and how many per road point and side. */
  tuftRange: number;
  tuftsPerSide: number;
};

export const QUALITY: Record<QualityName, Quality> = {
  low: { pixelRatio: 1, shadows: true, shadowMapSize: 1024, sceneryShadows: false, detailRange: 60, tuftRange: 80, tuftsPerSide: 2 },
  medium: { pixelRatio: 1.5, shadows: true, shadowMapSize: 2048, sceneryShadows: true, detailRange: 120, tuftRange: 150, tuftsPerSide: 4 },
  high: { pixelRatio: 2, shadows: true, shadowMapSize: 4096, sceneryShadows: true, detailRange: 220, tuftRange: 260, tuftsPerSide: 6 },
};
