/** The car's colours (the Your car screen). The setting keeps the id, so a colour can be tuned later. */
export const PAINTS = [
  { id: 'blue', name: 'Blue', colour: '#1e5bd8' },
  { id: 'lightblue', name: 'Light blue', colour: '#7fb6dc' },
  { id: 'green', name: 'Dark green', colour: '#12482c' },
  { id: 'yellow', name: 'Yellow', colour: '#ffcf00' },
  { id: 'orange', name: 'Orange', colour: '#ff7a00' },
  { id: 'red', name: 'Red', colour: '#c8141e' },
  { id: 'darkred', name: 'Dark red', colour: '#6e0f1a' },
  { id: 'sand', name: 'Sand', colour: '#c9b48c' },
  { id: 'white', name: 'White', colour: '#f4f4f0' },
  { id: 'silver', name: 'Silver', colour: '#868d94' },
  { id: 'grey', name: 'Grey', colour: '#4a4f55' },
  { id: 'black', name: 'Black', colour: '#101214' },
] as const;
export type PaintId = (typeof PAINTS)[number]['id'];

export const paintOf = (id: PaintId) => PAINTS.find((p) => p.id === id)!;
