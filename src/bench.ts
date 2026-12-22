/** The parts of a frame's work, timed separately: which one grows when the game slows down. */
export const FRAME_PARTS = ['input', 'physics', 'car', 'scenery', 'drawing', 'sound', 'hud'] as const;
export type FramePart = (typeof FRAME_PARTS)[number];
const PART_NAMES: Record<FramePart, string> = { input: 'controls', physics: 'physics', car: 'car and camera', scenery: 'scenery', drawing: 'handing over the drawing', sound: 'sound', hud: 'HUD' };

/**
 * The graphics card's own time per frame, where the browser allows measuring it (the
 * EXT_disjoint_timer_query_webgl2 extension): a query starts before drawing and ends after; the
 * card fills in the time a few frames later. Without it, a busy card only shows indirectly, as the
 * browser making the game wait when it hands over the next drawing.
 */
export class GraphicsTimer {
  readonly #gl: WebGL2RenderingContext;
  /** Null: not available, or it failed once (then it stays off rather than break the run). */
  #ext: { TIME_ELAPSED_EXT: number; GPU_DISJOINT_EXT: number } | null;
  readonly #waiting: WebGLQuery[] = [];
  readonly #spare: WebGLQuery[] = [];
  #open: WebGLQuery | null = null;

  constructor(gl: WebGL2RenderingContext) {
    this.#gl = gl;
    this.#ext = gl.getExtension('EXT_disjoint_timer_query_webgl2');
  }

  get available(): boolean {
    return this.#ext !== null;
  }

  begin(): void {
    if (!this.#ext || this.#open || this.#waiting.length > 8) return;
    this.#open = this.#spare.pop() ?? this.#gl.createQuery();
    this.#gl.beginQuery(this.#ext.TIME_ELAPSED_EXT, this.#open);
  }

  end(): void {
    if (!this.#ext || !this.#open) return;
    this.#gl.endQuery(this.#ext.TIME_ELAPSED_EXT);
    this.#waiting.push(this.#open);
    this.#open = null;
  }

  /** The times (ms) the card has filled in since the last call. */
  collect(): number[] {
    const gl = this.#gl;
    const times: number[] = [];
    if (!this.#ext) return times;
    try {
      this.#collect(times);
    } catch {
      this.#ext = null;
    }
    return times;
  }

  #collect(times: number[]): void {
    const gl = this.#gl;
    const ext = this.#ext!;
    // "Disjoint": something (a power change, another program) spoiled the timing; drop those.
    const spoiled = gl.getParameter(ext.GPU_DISJOINT_EXT) as boolean;
    while (this.#waiting.length && gl.getQueryParameter(this.#waiting[0], gl.QUERY_RESULT_AVAILABLE)) {
      const query = this.#waiting.shift()!;
      if (!spoiled) times.push((gl.getQueryParameter(query, gl.QUERY_RESULT) as number) / 1e6);
      this.#spare.push(query);
    }
  }
}

/** The results also show each stretch of this many metres: where on the stage it gets slow. */
const STRETCH = 500;

/**
 * Benchmark mode (?bench=1): the autopilot drives a whole stage in real time while every frame is
 * measured; at the finish a panel shows the results, to compare devices with a photo of the screen.
 *
 * Two times per frame:
 * - the frame time: from one frame to the next, what the player feels (16.7 ms = 60 fps);
 * - the work time: how long the game's own code took on the processor that frame (physics,
 *   preparing the drawing, sound, HUD). The graphics card works on after that, out of sight, so
 *   the work time shows the processor's spare room, not the graphics card's. Part of it is
 *   handing the drawing to the browser (renderer.render): when that part grows, the graphics card
 *   is behind and the browser makes the game wait for it.
 */
export class Benchmark {
  readonly #frameMs: number[] = [];
  readonly #workMs: number[] = [];
  /** Frames and time per whole second of driving, and where on the stage that second was. */
  readonly #seconds: { frames: number; ms: number; metres: number }[] = [];
  /** Per stretch of STRETCH metres of road: frames, their time and the processor's work. */
  readonly #stretches: { frames: number; ms: number; work: number[]; draw: number[]; step: number[]; card: number[] }[] = [];
  /** False: this browser can't time the graphics card. */
  cardTimed = true;
  /** The slowest frame and where on the stage it was. */
  #worst = { ms: 0, work: 0, workBefore: 0, metres: 0, seconds: 0 };
  #lastWork = 0;
  /** Time measured so far, ms. */
  #elapsed = 0;
  #maxCalls = 0;
  /** Sums over all frames: each part's time, the physics ticks, the whole work. */
  readonly #partSums: Record<FramePart, number> = { input: 0, physics: 0, car: 0, scenery: 0, drawing: 0, sound: 0, hud: 0 };
  #ticks = 0;
  #workSum = 0;
  #maxTriangles = 0;

  /** One measured frame. */
  frame(frameMs: number, workMs: number, parts: Readonly<Record<FramePart, number>>, ticks: number, metres: number, calls: number, triangles: number): void {
    this.#frameMs.push(frameMs);
    this.#workMs.push(workMs);
    let second = this.#seconds.at(-1);
    if (!second || second.ms >= 1000) this.#seconds.push((second = { frames: 0, ms: 0, metres }));
    second.frames++;
    second.ms += frameMs;
    const stretch = (this.#stretches[Math.floor(Math.max(0, metres) / STRETCH)] ??= { frames: 0, ms: 0, work: [], draw: [], step: [], card: [] });
    stretch.frames++;
    stretch.ms += frameMs;
    stretch.work.push(workMs);
    stretch.draw.push(parts.drawing);
    if (ticks > 0) stretch.step.push(parts.physics / ticks);
    for (const part of FRAME_PARTS) this.#partSums[part] += parts[part];
    this.#ticks += ticks;
    this.#workSum += workMs;
    if (frameMs > this.#worst.ms) this.#worst = { ms: frameMs, work: workMs, workBefore: this.#lastWork, metres, seconds: this.#elapsed / 1000 };
    this.#lastWork = workMs;
    this.#elapsed += frameMs;
    this.#maxCalls = Math.max(this.#maxCalls, calls);
    this.#maxTriangles = Math.max(this.#maxTriangles, triangles);
  }

  /** Graphics card times that came in this frame (they arrive a few frames late: close enough). */
  card(times: number[], metres: number): void {
    const stretch = this.#stretches[Math.floor(Math.max(0, metres) / STRETCH)];
    if (stretch) stretch.card.push(...times);
  }

  /** The results as lines of text. */
  report(device: string[]): string[] {
    const frames = this.#frameMs.length;
    if (frames === 0) return ['No frames measured'];
    const total = this.#frameMs.reduce((a, b) => a + b, 0);
    const sorted = [...this.#frameMs].sort((a, b) => a - b);
    const work = [...this.#workMs].sort((a, b) => a - b);
    const at = (list: number[], share: number) => list[Math.min(list.length - 1, Math.floor(list.length * share))];
    const slow = this.#frameMs.filter((ms) => ms > 20).length;
    // The slowest whole second (the last one may be short: leave it out when there are others).
    const full = this.#seconds.filter((s) => s.ms >= 1000);
    const worst = (full.length ? full : this.#seconds).reduce((a, b) => (b.frames * 1000) / b.ms < (a.frames * 1000) / a.ms ? b : a);
    const fps = (n: number) => n.toFixed(0);
    return [
      `Average ${fps((frames * 1000) / total)} fps over ${(total / 1000).toFixed(0)} s (${frames} frames)`,
      `Slowest 1 % of frames: ${fps(1000 / at(sorted, 0.99))} fps (${at(sorted, 0.99).toFixed(1)} ms) · worst frame ${this.#worst.ms.toFixed(0)} ms (the game's own work: ${this.#worst.workBefore.toFixed(0)} ms in the frame before, ${this.#worst.work.toFixed(0)} ms in it), at ${this.#worst.metres.toFixed(0)} m, ${this.#worst.seconds.toFixed(0)} s in`,
      `Frames slower than 50 fps: ${((slow * 100) / frames).toFixed(1)} %`,
      `Slowest second: ${fps((worst.frames * 1000) / worst.ms)} fps, at ${worst.metres.toFixed(0)} m`,
      `Processor work per frame: ${at(work, 0.5).toFixed(1)} ms typical, ${at(work, 0.99).toFixed(1)} ms slowest 1 % (of 16.7 ms at 60 fps)`,
      `Every ${STRETCH} m, fps: ${[...this.#stretches].map((s) => (s ? fps((s.frames * 1000) / s.ms) : '–')).join(' · ')}`,
      `Every ${STRETCH} m, processor work (typical ms): ${[...this.#stretches].map((s) => (s ? at([...s.work].sort((a, b) => a - b), 0.5).toFixed(0) : '–')).join(' · ')}`,
      `Every ${STRETCH} m, of that handing over the drawing (typical ms): ${[...this.#stretches].map((s) => (s ? at([...s.draw].sort((a, b) => a - b), 0.5).toFixed(0) : '–')).join(' · ')}`,
      `Every ${STRETCH} m, one physics step (typical ms): ${[...this.#stretches].map((s) => (s?.step.length ? at([...s.step].sort((a, b) => a - b), 0.5).toFixed(1) : '–')).join(' · ')}`,
      this.cardTimed
        ? `Every ${STRETCH} m, graphics card's own time per frame (typical ms): ${[...this.#stretches].map((s) => (s?.card.length ? at([...s.card].sort((a, b) => a - b), 0.5).toFixed(0) : '–')).join(' · ')}`
        : "Graphics card's own time: not measured (add &cardtime=1; not every browser can)",
      `Where the work goes (average ms per frame): ${FRAME_PARTS.map((p) => `${PART_NAMES[p]} ${(this.#partSums[p] / frames).toFixed(1)}`).join(' · ')} · rest ${((this.#workSum - FRAME_PARTS.reduce((sum, p) => sum + this.#partSums[p], 0)) / frames).toFixed(1)} · physics ticks per frame ${(this.#ticks / frames).toFixed(2)}`,
      `Most drawn in a frame: ${this.#maxCalls} draw calls, ${(this.#maxTriangles / 1e6).toFixed(2)} M triangles`,
      ...device,
    ];
  }
}
