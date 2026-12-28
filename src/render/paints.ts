/**
 * The car's colours and its racing stripes (the Your car screen): what there is to choose from.
 * The settings keep the ids, so a colour or a design can be tuned later. stripes.ts draws the stripes.
 */

/** `stripes`: the stripe colour that goes best with this paint. */
export const PAINTS = [
  { id: 'blue', name: 'Blue', colour: '#1e5bd8', stripes: 'white' },
  { id: 'lightblue', name: 'Light blue', colour: '#7fb6dc', stripes: 'black' },
  { id: 'green', name: 'Dark green', colour: '#12482c', stripes: 'white' },
  { id: 'yellow', name: 'Yellow', colour: '#ffcf00', stripes: 'black' },
  { id: 'orange', name: 'Orange', colour: '#ff7a00', stripes: 'black' },
  { id: 'red', name: 'Red', colour: '#c8141e', stripes: 'white' },
  { id: 'darkred', name: 'Dark red', colour: '#6e0f1a', stripes: 'white' },
  { id: 'sand', name: 'Sand', colour: '#c9b48c', stripes: 'black' },
  { id: 'white', name: 'White', colour: '#f4f4f0', stripes: 'black' },
  { id: 'silver', name: 'Silver', colour: '#868d94', stripes: 'black' },
  { id: 'grey', name: 'Grey', colour: '#4a4f55', stripes: 'white' },
  { id: 'black', name: 'Black', colour: '#101214', stripes: 'white' },
] as const;
export type PaintId = (typeof PAINTS)[number]['id'];

export const paintOf = (id: PaintId) => PAINTS.find((p) => p.id === id)!;

/** One stripe along the car, from one side of it to the other: metres from the middle, right is +. */
export type Band = readonly [from: number, to: number];

/** The designs, each of at most two bands (`mirrored`: on both sides of the middle). */
export const STRIPES: readonly { id: StripesId; name: string; mirrored: boolean; bands: readonly Band[] }[] = [
  { id: 'none', name: 'None', mirrored: false, bands: [] },
  { id: 'twin', name: 'Twin', mirrored: true, bands: [[0.06, 0.26]] },
  { id: 'wide', name: 'Wide', mirrored: true, bands: [[0, 0.19], [0.24, 0.275]] },
  { id: 'offset', name: 'Offset', mirrored: false, bands: [[-0.52, -0.22], [-0.17, -0.12]] },
];
export type StripesId = 'none' | 'twin' | 'wide' | 'offset';

export const stripesOf = (id: StripesId) => STRIPES.find((s) => s.id === id)!;

/** The stripes' colour: one of the paints, or `match`, the one that goes best with the car's paint. */
export type StripeColour = PaintId | 'match';

export const stripePaintOf = (paint: PaintId, colour: StripeColour) => paintOf(colour === 'match' ? paintOf(paint).stripes : colour);
