import { dailyId, DAY_MS } from '../../src/sim/daily.ts';
import type { LandId } from '../../src/sim/lands.ts';
import { dailySigns, sign } from './billboards.ts';
import type { StageSpec } from './generate.ts';

/**
 * The fixed stages. Changing a seed changes the stage (and makes old times meaningless), so a
 * released stage keeps its seed for good. Five billboards stand on each, in the order they are passed:
 * ten for each of three games, LorCiv's until LorCraft takes them over on its opening day. The first is always one of
 * those, and all of them are at places the tool finds (billboards.ts) unless one is given here.
 */
export const STAGES: StageSpec[] = [
  { id: 'tuscany-1', name: "Val d'Orcia", region: 'Tuscany', seed: 1001, billboards: [sign('civ-2'), sign('conquest-4'), sign('chess-3'), sign('civ-1'), sign('chess-2')] },
  { id: 'tuscany-2', name: 'Crete Senesi', region: 'Tuscany', seed: 2001, billboards: [sign('civ-3'), sign('conquest-3'), sign('chess-2'), sign('civ-4'), sign('conquest-1')] },
  { id: 'tuscany-3', name: 'Chianti', region: 'Tuscany', seed: 3001, billboards: [sign('civ-2'), sign('conquest-1'), sign('chess-1'), sign('civ-1'), sign('chess-4')] },
  {
    id: 'utah-1', name: 'Monument Valley', region: 'Utah', land: 'monument-valley', seed: 4001,
    // Approved by driving past them (2026-12-29), so they keep their places.
    billboards: [
      { ...sign('civ-3'), place: { x: 219.5, z: -16.5, fx: -0.999, fz: 0.043 } },
      { ...sign('chess-1'), place: { x: 552.1, z: 205.2, fx: -0.772, fz: -0.636 } },
      { ...sign('conquest-2'), place: { x: 1202.7, z: -14, fx: -0.949, fz: 0.314 } },
      { ...sign('chess-4'), place: { x: 3092.5, z: -352.2, fx: -0.997, fz: -0.08 } },
      { ...sign('conquest-4'), place: { x: 3725.5, z: -148, fx: -0.932, fz: -0.364 } },
    ],
  },
  { id: 'utah-2', name: 'Arches', region: 'Utah', land: 'arches', seed: 5001, billboards: [sign('civ-1'), sign('conquest-2'), sign('chess-4'), sign('civ-4'), sign('conquest-3')] },
  { id: 'utah-3', name: 'Bryce Canyon', region: 'Utah', land: 'bryce', seed: 6024, billboards: [sign('civ-3'), sign('conquest-2'), sign('chess-3'), sign('conquest-3'), sign('chess-2')] },
];

/**
 * Where the Daily Stages lie: the regions take turns day by day, and a region's lands take turns
 * among themselves (Tuscany, Monument Valley, Tuscany, Arches, Tuscany, Bryce Canyon). A new region is
 * one more entry. The names are real places in the region, used one after the other (none is a fixed
 * stage's); Monument Valley's lie on the Utah side of the border.
 */
export const DAILY_REGIONS: { region: string; lands: { land?: LandId; names: string[] }[] }[] = [
  {
    region: 'Tuscany',
    lands: [
      {
        names: [
          'Pienza', 'Volterra', 'Radda', 'Cortona', 'Asciano', 'Montepulciano', 'Certaldo', 'Pitigliano',
          'Greve', 'Radicofani', 'Anghiari', 'San Gimignano', 'Bolgheri', 'Murlo', 'Castellina', 'Sarteano',
          'Vinci', 'Monteriggioni', 'Scansano', 'Lucignano', 'Panzano', 'Bagno Vignoni', 'Suvereto', 'Poppi',
          'Buonconvento', 'Gaiole', 'Sovana', 'Cetona', "Casole d'Elsa", 'Trequanda', 'Barga', 'Monticchiello',
          'Massa Marittima', 'Sinalunga', 'Montefioralle', 'Chiusi', 'Saturnia', 'San Quirico', 'Petroio',
          "Colle Val d'Elsa", "Castiglione d'Orcia",
        ],
      },
    ],
  },
  {
    region: 'Utah',
    lands: [
      {
        land: 'monument-valley',
        names: [
          'Mexican Hat', 'Eagle Mesa', 'Valley of the Gods', 'Brighams Tomb', 'Oljato', 'Sentinel Mesa', 'Goosenecks',
          'King-on-his-Throne', 'Halchita', 'Setting Hen', 'Moki Dugway', 'Cedar Mesa', 'Bluff',
        ],
      },
      {
        land: 'arches',
        names: [
          'Delicate Arch', 'Fiery Furnace', 'Park Avenue', 'Devils Garden', 'Balanced Rock', 'Courthouse Towers', 'Landscape Arch',
          'Salt Valley', 'Double Arch', 'Tower of Babel', 'Klondike Bluffs', 'Wolfe Ranch', 'Petrified Dunes', 'Turret Arch',
        ],
      },
      {
        land: 'bryce',
        names: [
          "Thor's Hammer", 'Fairyland Point', 'Inspiration Point', "Queen's Garden", 'Rainbow Point', 'Wall Street', 'Sunrise Point',
          'Silent City', 'Agua Canyon', 'Paria View', 'Mossy Cave', 'Navajo Loop', 'Yovimpa Point', 'Boat Mesa',
        ],
      },
    ],
  },
];

/**
 * A day's Daily Stage: place, name, billboards and first seed from the date. The days' seeds are 1000 apart, so the
 * seeds tried after a failed check never reach the next day's.
 */
export function dailySpec(day: string): StageSpec {
  const n = Date.parse(`${day}T00:00:00Z`) / DAY_MS;
  const { region, lands } = DAILY_REGIONS[n % DAILY_REGIONS.length];
  const turn = Math.floor(n / DAILY_REGIONS.length); // how many this region has had
  const { land, names } = lands[turn % lands.length];
  const name = names[Math.floor(turn / lands.length) % names.length];
  return { id: dailyId(day), name, region, ...(land && { land }), seed: n * 1000, billboards: dailySigns(n) };
}
