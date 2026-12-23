/**
 * Keeps the screen awake while driving (the Screen Wake Lock API). On the Xbox, after about 45 s
 * without controller input the system slows the browser to a third of its speed (benchmarks.md);
 * a wake lock may count as "someone is here". It also stops phones dimming during a run.
 *
 * The browser drops the lock when the page is hidden, so it is asked for again when the page
 * comes back. Where the API is missing or refuses, nothing else changes.
 */
export class KeepAwake {
  #wanted = false;
  #lock: WakeLockSentinel | null = null;
  #asking = false;
  /** What happened, for the benchmark's results: held, refused (why), or not available. */
  status = 'wakeLock' in navigator ? 'not asked yet' : 'not available in this browser';

  constructor() {
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible') this.#update();
    });
  }

  /** Every frame: whether the screen should stay awake now. Only acts when this changes. */
  want(wanted: boolean): void {
    if (wanted === this.#wanted) return;
    this.#wanted = wanted;
    this.#update();
  }

  #update(): void {
    if (!('wakeLock' in navigator)) return;
    if (!this.#wanted) {
      const lock = this.#lock;
      this.#lock = null;
      void lock?.release().catch(() => {});
      return;
    }
    if ((this.#lock && !this.#lock.released) || this.#asking || document.visibilityState !== 'visible') return;
    this.#asking = true;
    navigator.wakeLock
      .request('screen')
      .then((lock) => {
        this.#asking = false;
        this.status = 'held';
        // Wanted no more while the browser was answering.
        if (!this.#wanted) return void lock.release().catch(() => {});
        this.#lock = lock;
      })
      .catch((err: unknown) => {
        this.#asking = false;
        this.status = `refused (${err instanceof Error ? err.message : String(err)})`;
      });
  }
}
