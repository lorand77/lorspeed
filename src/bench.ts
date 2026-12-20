/**
 * Benchmark mode (?bench=1): the autopilot drives a whole stage in real time while every frame is
 * measured; at the finish a panel shows the results, to compare devices with a photo of the screen.
 *
 * Two times per frame:
 * - the frame time: from one frame to the next, what the player feels (16.7 ms = 60 fps);
 * - the work time: how long the game's own code took on the processor that frame (physics,
 *   preparing the drawing, sound, HUD). The graphics card works on after that, out of sight, so
 *   the work time shows the processor's spare room, not the graphics card's.
 */
export class Benchmark {
  readonly #frameMs: number[] = [];
  readonly #workMs: number[] = [];
  /** Frames and time per whole second of driving, and where on the stage that second was. */
  readonly #seconds: { frames: number; ms: number; metres: number }[] = [];
  /** The slowest frame and where on the stage it was. */
  #worst = { ms: 0, metres: 0, seconds: 0 };
  /** Time measured so far, ms. */
  #elapsed = 0;
  #maxCalls = 0;
  #maxTriangles = 0;

  /** One measured frame. */
  frame(frameMs: number, workMs: number, metres: number, calls: number, triangles: number): void {
    this.#frameMs.push(frameMs);
    this.#workMs.push(workMs);
    let second = this.#seconds.at(-1);
    if (!second || second.ms >= 1000) this.#seconds.push((second = { frames: 0, ms: 0, metres }));
    second.frames++;
    second.ms += frameMs;
    if (frameMs > this.#worst.ms) this.#worst = { ms: frameMs, metres, seconds: this.#elapsed / 1000 };
    this.#elapsed += frameMs;
    this.#maxCalls = Math.max(this.#maxCalls, calls);
    this.#maxTriangles = Math.max(this.#maxTriangles, triangles);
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
      `Slowest 1 % of frames: ${fps(1000 / at(sorted, 0.99))} fps (${at(sorted, 0.99).toFixed(1)} ms) · worst frame ${this.#worst.ms.toFixed(0)} ms, at ${this.#worst.metres.toFixed(0)} m, ${this.#worst.seconds.toFixed(0)} s in`,
      `Frames slower than 50 fps: ${((slow * 100) / frames).toFixed(1)} %`,
      `Slowest second: ${fps((worst.frames * 1000) / worst.ms)} fps, at ${worst.metres.toFixed(0)} m`,
      `Processor work per frame: ${at(work, 0.5).toFixed(1)} ms typical, ${at(work, 0.99).toFixed(1)} ms slowest 1 % (of 16.7 ms at 60 fps)`,
      `Most drawn in a frame: ${this.#maxCalls} draw calls, ${(this.#maxTriangles / 1e6).toFixed(2)} M triangles`,
      ...device,
    ];
  }
}
