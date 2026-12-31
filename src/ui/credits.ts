/**
 * The Credits screen: every asset in the game, as in assets/CREDITS.md (test/credits.test.ts compares
 * them). CC BY asks for the work's name, its author, links to the work and the licence, and what was changed.
 */
export type Credit = {
  kind: string;
  works: { name: string; url?: string }[];
  who: string;
  whoUrl?: string;
  /** What this game changed about it. */
  changes?: string;
  licence: keyof typeof LICENCES;
};

/** The game's own copy of the licences whose text must come with the work. */
const TEXTS = '/licences.txt';

export const LICENCES = {
  'CC BY 4.0': 'https://creativecommons.org/licenses/by/4.0/',
  'CC BY 3.0': 'https://creativecommons.org/licenses/by/3.0/',
  CC0: 'https://creativecommons.org/publicdomain/zero/1.0/',
  'SIL Open Font License': TEXTS,
  'MIT, Apache 2.0': TEXTS,
} as const;

const oga = (page: string) => `https://opengameart.org/content/${page}`;
const haven = (asset: string) => `https://polyhaven.com/a/${asset}`;

export const CREDITS: Credit[] = [
  { kind: 'Car', works: [{ name: 'Asti Stradale ’89', url: 'https://sketchfab.com/3d-models/asti-stradale-89-low-poly-model-97b15b067111443ebe05840137b49c65' }], who: 'Daniel Zhabotinsky', whoUrl: 'https://sketchfab.com/DanielZhabotinsky', changes: 'badges and plates removed, smaller textures, new colours', licence: 'CC BY 4.0' },
  { kind: 'Plants', works: [{ name: 'Olive tree', url: 'https://poly.pizza/m/cKHksYy9jPk' }, { name: 'Tuft of grass', url: 'https://poly.pizza/m/3tyh15Fbmsx' }], who: 'Poly by Google', changes: 'smaller textures, new colours', licence: 'CC BY 3.0' },
  { kind: 'Music', works: [{ name: 'The Recon Mission', url: oga('the-recon-mission') }, { name: 'Fight Them Until We Can’t', url: oga('fight-them-until-we-cant') }, { name: 'The Wreck', url: oga('the-wreck') }], who: 'Zander Noriega', whoUrl: 'https://opengameart.org/users/zander-noriega', changes: 'trimmed, levelled', licence: 'CC BY 3.0' },
  { kind: 'Music', works: [{ name: 'Heavy Metal Riffs – 3HR.MT3', url: oga('heavy-metal-riffs-3hrmt3') }], who: 'Music by Tri-Tachyon – soundcloud.com/tri-tachyon/albums', whoUrl: 'https://soundcloud.com/tri-tachyon/albums', changes: 'trimmed, levelled', licence: 'CC BY 4.0' },
  { kind: 'Music', works: [{ name: 'Boss Battle #9', url: oga('boss-battle-9-metal') }], who: 'nene', changes: 'trimmed, levelled', licence: 'CC0' },
  { kind: 'Tyre squeal', works: [{ name: 'Car tire squeal skid loop', url: oga('car-tire-squeal-skid-loop') }], who: 'audible-edge (Tom Haigh)', changes: 'made mono, compressed', licence: 'CC BY 3.0' },
  { kind: 'Engine sound', works: [{ name: 'The Dyno Sessions: 190E', url: 'https://freesound.org/people/Chippy569/packs/9658/' }], who: 'Chippy569 (Track Time Audio)', licence: 'CC0' },
  { kind: 'Skies', works: [{ name: 'Kloofendal 48d Partly Cloudy', url: haven('kloofendal_48d_partly_cloudy_puresky') }, { name: 'Syferfontein 18d Clear', url: haven('syferfontein_18d_clear_puresky') }], who: 'Poly Haven', licence: 'CC0' },
  { kind: 'Ground and rock', works: [{ name: 'Clean Asphalt', url: haven('clean_asphalt') }, { name: 'Grass Ground', url: haven('grass_ground') }, { name: 'Red Laterite Soil Stones', url: haven('red_laterite_soil_stones') }, { name: 'Cliff Side', url: haven('cliff_side') }], who: 'Poly Haven', licence: 'CC0' },
  { kind: 'Fonts', works: [{ name: 'Barlow Semi Condensed', url: 'https://fonts.google.com/specimen/Barlow+Semi+Condensed' }, { name: 'Inter', url: 'https://fonts.google.com/specimen/Inter' }], who: 'The Barlow and Inter Project Authors', licence: 'SIL Open Font License' },
  { kind: 'Software', works: [{ name: 'Three.js (3D)', url: 'https://threejs.org' }, { name: 'Rapier (physics)', url: 'https://rapier.rs' }], who: 'three.js authors; Dimforge', licence: 'MIT, Apache 2.0' },
];
