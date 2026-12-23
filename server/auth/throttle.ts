/**
 * Throttling for log-in and sign-up, from LorConquest. Both hash a password, which is slow on
 * purpose, so without limits anyone could guess passwords without end, make accounts by the
 * thousand, or keep the processor busy hashing. Two defences, both in memory (a restart forgets
 * them, fine for one server): sliding windows per client address for failed log-ins and for
 * sign-ups, and a cap on hashes running at once (a request over it is refused, not queued).
 */

function createLimiter(max: number, windowMs: number) {
  const hits = new Map<string, number[]>();
  const recent = (key: string, now: number) => {
    const kept = (hits.get(key) ?? []).filter((t) => now - t < windowMs);
    if (kept.length) hits.set(key, kept);
    else hits.delete(key);
    return kept;
  };
  return {
    blocked: (key: string) => recent(key, Date.now()).length >= max,
    hit(key: string): void {
      const now = Date.now();
      hits.set(key, [...recent(key, now), now]);
    },
    sweep(): void {
      const now = Date.now();
      for (const key of [...hits.keys()]) recent(key, now);
    },
  };
}

export type Limits = { windowMs: number; loginMax: number; registerMax: number; hashMax: number };
export type Throttles = ReturnType<typeof createThrottles>;

export function createThrottles({ windowMs, loginMax, registerMax, hashMax }: Limits) {
  const loginFailures = createLimiter(loginMax, windowMs);
  const registrations = createLimiter(registerMax, windowMs);
  const timer = setInterval(() => {
    loginFailures.sweep();
    registrations.sweep();
  }, 60 * 1000);
  timer.unref();
  let inFlight = 0;
  return {
    loginFailures,
    registrations,
    /** Claims one of the hash slots: a release function, or null when all are taken. */
    acquireHashSlot(): (() => void) | null {
      if (inFlight >= hashMax) return null;
      inFlight++;
      let released = false;
      return () => {
        if (!released) {
          released = true;
          inFlight--;
        }
      };
    },
    stop: () => clearInterval(timer),
  };
}
