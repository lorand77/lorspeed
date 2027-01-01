/**
 * Every number that shapes how the car drives, in one place.
 *
 * Units: metres, kilograms, seconds, newtons, radians; speeds in m/s (× 3.6 = km/h).
 * The car's own frame ("chassis frame") is the model's: +x forward, +y up, +z right.
 */

export type WheelPosition = 'FL' | 'FR' | 'RL' | 'RR';

export const CAR = {
  // ---- Body -------------------------------------------------------------------------------
  /** Total mass, kg. */
  mass: 1250,
  /**
   * Centre of mass, chassis frame. Lower than a real car's (about 0.5 m above the road), so the
   * car leans less and doesn't roll over in hard corners: an arcade choice.
   */
  centreOfMass: { x: -0.04, y: 0.36, z: 0 },
  /**
   * Resistance to turning around each axis (roll about x, yaw about y, pitch about z), kg·m².
   * Higher yaw inertia makes the car calmer to rotate.
   */
  inertia: { x: 520, y: 2300, z: 1900 },
  /** Two rounded boxes for collisions: the lower body and the cabin. Centre and half-size, chassis frame. */
  colliders: [
    { centre: { x: -0.02, y: 0.62, z: 0 }, half: { x: 1.93, y: 0.32, z: 0.9 }, rounding: 0.12 },
    { centre: { x: -0.45, y: 1.12, z: 0 }, half: { x: 1.15, y: 0.24, z: 0.72 }, rounding: 0.1 },
  ],
  /** Slows all rotation a little: steadies the car in the air and in slides. */
  angularDamping: 0.6,

  // ---- Wheels and suspension ------------------------------------------------------------------
  /** Wheel centres at rest (car standing still), chassis frame, measured from the model. */
  wheels: [
    { name: 'FL', x: 1.221, y: 0.338, z: -0.719, front: true },
    { name: 'FR', x: 1.221, y: 0.338, z: 0.719, front: true },
    { name: 'RL', x: -1.301, y: 0.338, z: -0.738, front: false },
    { name: 'RR', x: -1.301, y: 0.338, z: 0.737, front: false },
  ] as const satisfies readonly { name: WheelPosition; x: number; y: number; z: number; front: boolean }[],
  wheelRadius: 0.3,
  suspension: {
    /** Longest the spring gets with the wheel hanging free, m. */
    restLength: 0.24,
    /** How far it may compress or extend from rest, m. */
    travel: 0.16,
    /**
     * Spring strength per kg of car (Rapier and Bullet multiply by the car's mass).
     * 4 × stiffness ÷ 9.81 … the car sinks 9.81 / (4 × stiffness) m when it settles: here 6 cm.
     */
    stiffness: 40,
    /** Damping while compressing and while extending: stops the car bouncing. */
    compression: 2.6,
    relaxation: 3.2,
    maxForce: 80000,
  },

  // ---- Grip -------------------------------------------------------------------------------------
  /**
   * Tyre friction: how many g of sideways or forward force a tyre can take before it slides, on
   * grip 1 asphalt. Real road cars ≈ 1. A little less at the rear, like a rally car's set-up, so
   * letting go of the gas in a fast bend moves the tail: by up to 25°. With 1.25 it was 18°, with
   * 1.3 it hardly moved (6°, too easy), with 1.2 it swung out by 31°.
   */
  frictionFront: 1.3,
  frictionRear: 1.23,
  /** How strongly the tyres resist sliding sideways below their limit (1 = fully). */
  sideStiffness: 1.0,
  /** Rear friction × this while the handbrake is held: the rear steps out. frictionRear × this stays 0.54. */
  handbrakeRearFriction: 0.439,

  // ---- Steering -----------------------------------------------------------------------------
  steering: {
    /** Full lock at standstill, rad (0.6 ≈ 34°). */
    maxAngle: 0.6,
    /**
     * Less lock at speed: the lock is maxAngle ÷ (1 + speed ÷ falloffSpeed). With 11 m/s, full lock
     * at 100 km/h is about a third of standstill lock, at 150 km/h about a quarter.
     */
    falloffSpeed: 11,
    /** How fast the steering can move, in full-locks per second (stops twitchy stick flicks). */
    rate: 4.5,
    /**
     * Help when steering into a slide: the front wheels are turned this much towards where the car
     * is actually going (0 = no help, 1 = fully).
     */
    countersteer: 0.6,
  },

  // ---- Engine and gearbox -------------------------------------------------------------------
  engine: {
    idleRpm: 900,
    redlineRpm: 7000,
    /** Torque curve, [rpm, newton-metres]; straight lines between the points. */
    torque: [
      [900, 170],
      [2500, 290],
      [4500, 330],
      [6000, 310],
      [7000, 260],
    ] as const satisfies readonly (readonly [number, number])[],
    /** When pulling away the clutch slips: the engine revs to at least this with full throttle. */
    launchRpm: 4000,
    /** Engine braking with the throttle off, as a force at the wheels per 1000 rpm, N. */
    engineBraking: 300,
  },
  gearbox: {
    /** Forward gear ratios. */
    ratios: [3.5, 2.12, 1.48, 1.12, 0.89],
    reverse: 3.3,
    /** Final drive ratio (differential). */
    final: 3.9,
    /** Share of engine power reaching the wheels. */
    efficiency: 0.85,
    upshiftRpm: 6700,
    downshiftRpm: 3000,
    /** No drive during a shift, s. */
    shiftTime: 0.15,
    /** Top speed in reverse, m/s (≈ 25 km/h). */
    maxReverseSpeed: 7,
  },
  /** All-wheel drive: share of the drive going to the front wheels. */
  frontDrive: 0.4,

  // ---- Brakes -------------------------------------------------------------------------------
  /** Total braking force with the pedal fully down, N (≈ 1.1 g). */
  brakeForce: 13500,
  /** Share of braking at the front. */
  brakeFront: 0.62,
  /** Handbrake force on the rear wheels, N. */
  handbrakeForce: 7001,
  /**
   * Stability control: braking moves the weight to the front wheels, so in a bend the light rear
   * would slide out and the car spin. While braking, a car turning faster than the steering asks
   * is held back. Firm enough for a light touch of steering too: full braking from 100 km/h with
   * 10% steering asks for about 21° and turns the car 34° (at 3 it was 77°, out of nowhere; at 16,
   * 29°, but too easy).
   */
  stability: {
    /** How firmly: the share of the excess turning taken out per second with the pedal fully down (0 = off). */
    strength: 8,
    /** The most turning the steering can ask for, as sideways g: about what the tyres can hold. */
    maxG: 1.1,
  },

  // ---- Air and road -------------------------------------------------------------------------
  /** Air drag: force = drag × speed², N. Sets the top speed (≈ 210 km/h). */
  drag: 0.72,
  /** Downforce: force = downforce × speed², pushes the car onto the road. More grip at speed. */
  downforce: 1.2,
  /** Rolling resistance as a share of the car's weight. */
  rollingResistance: 0.015,
  /**
   * Dirty tyres: back on the road after the grass, a wheel has up to this much less grip (0.25 =
   * a quarter), which wears off in about a second of driving. Off-road numbers: surfaces.ts.
   */
  dirtyGrip: 0.25,
  /** How fast the dirt wears off: share per second at 36 km/h and above (slower when crawling). */
  dirtWearsOff: 1,

  /** How far above the road the car is put on a reset, m. */
  resetHeight: 0.6,
} as const;

export type CarTuning = typeof CAR;
