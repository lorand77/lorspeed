import type { Surface } from './surfaces.ts';

export type Vec = { x: number; y: number; z: number };

/** What a shape looks like; the renderer picks a material for each. */
export type Look = 'ground' | 'wall' | 'ramp' | 'bump';

/** The test ground is made of these. The physics and the renderer build from the same list. */
export type GroundShape =
  | { kind: 'box'; centre: Vec; half: Vec; surface: Surface; look: Look }
  /** A convex shape through these corner points (ramps). */
  | { kind: 'hull'; points: Vec[]; surface: Surface; look: Look }
  /** A rounded bar lying across the x direction, half sunk into the ground (speed bumps). */
  | { kind: 'bump'; centre: Vec; radius: number; halfLength: number; surface: Surface; look: Look };

export type Ground = {
  shapes: GroundShape[];
  /** Where the car starts, facing +x. */
  start: Vec;
  /** Half the width of the square ground, m. */
  halfSize: number;
};

/** A ramp across the x direction: a slice of the profile [x, height] pairs, `width` wide, centred on z. */
function ramp(profile: [number, number][], z: number, width: number): GroundShape {
  const points: Vec[] = [];
  for (const [x, h] of profile) {
    // Corners at ground level start slightly below it, so the ramp has no seam with the floor.
    const y = h === 0 ? -0.1 : h;
    points.push({ x, y, z: z - width / 2 }, { x, y, z: z + width / 2 });
  }
  return { kind: 'hull', points, surface: 'concrete', look: 'ramp' };
}

/**
 * Milestone 1's test ground: a flat square of asphalt with a low wall round it, and along the
 * x axis in front of the start: a small jump, a big jump (to the side), a tabletop, speed bumps,
 * a washboard and a crest. Everywhere else is open space for turning and sliding.
 */
export function testGround(): Ground {
  const halfSize = 400;
  const shapes: GroundShape[] = [
    { kind: 'box', centre: { x: 0, y: -0.5, z: 0 }, half: { x: halfSize, y: 0.5, z: halfSize }, surface: 'asphalt', look: 'ground' },
  ];

  // Walls round the edge.
  const wall = { y: 0.6, half: 0.6, thick: 1 };
  for (const side of [-1, 1]) {
    shapes.push(
      { kind: 'box', centre: { x: side * halfSize, y: wall.y, z: 0 }, half: { x: wall.thick, y: wall.half, z: halfSize }, surface: 'concrete', look: 'wall' },
      { kind: 'box', centre: { x: 0, y: wall.y, z: side * halfSize }, half: { x: halfSize, y: wall.half, z: wall.thick }, surface: 'concrete', look: 'wall' },
    );
  }

  // Small jump straight ahead, big jump to its left.
  shapes.push(ramp([[-90, 0], [-80, 0], [-80, 1.0]], 0, 6));
  shapes.push(ramp([[-75, 0], [-60, 0], [-60, 2.0]], -40, 8));
  // Tabletop: up, flat, down.
  shapes.push(ramp([[0, 0], [12, 1.5], [22, 1.5], [34, 0]], 0, 7));
  // Speed bumps: 10 cm high, 1.3 m across (a wide bar mostly sunk into the ground).
  for (let i = 0; i < 6; i++) {
    shapes.push({ kind: 'bump', centre: { x: 80 + i * 8, y: -0.8, z: 0 }, radius: 0.9, halfLength: 4, surface: 'concrete', look: 'bump' });
  }
  // Washboard: many small ripples, 5 cm high.
  for (let i = 0; i < 16; i++) {
    shapes.push({ kind: 'bump', centre: { x: 150 + i * 1.5, y: -0.25, z: 0 }, radius: 0.3, halfLength: 4, surface: 'asphalt', look: 'bump' });
  }
  // Crest: a long gentle hill to take flat out.
  shapes.push(ramp([[200, 0], [235, 3.5], [270, 0]], 0, 10));

  return { shapes, start: { x: -150, y: 0.1, z: 0 }, halfSize };
}
