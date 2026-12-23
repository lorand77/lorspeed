/**
 * The error panel: when something breaks (a JavaScript error, a failed promise, the graphics card
 * dropping the 3D canvas), say so on screen with the details, instead of a frozen or blank page.
 * Devices without developer tools (the Xbox, phones) are only debuggable this way: a photo of
 * the panel tells what went wrong and on what.
 */

/** What the game knows about the device (set once the renderer exists). */
let describe: () => string[] = () => [`Browser: ${navigator.userAgent}`];
let shown = false;

export function setDeviceDescription(lines: () => string[]): void {
  describe = lines;
}

/** Shows the panel. Only the first problem: later ones are usually its consequences. */
export function showError(title: string, error?: unknown): void {
  if (shown) return;
  shown = true;
  const lines = [title];
  if (error instanceof Error) {
    lines.push(`${error.name}: ${error.message}`);
    // Where it happened: the first few lines of the stack (Chrome repeats the message first).
    const stack = (error.stack ?? '').split('\n').filter((l) => l.trim() && l.trim() !== `${error.name}: ${error.message}`);
    lines.push(...stack.slice(0, 6).map((l) => `  ${l.trim()}`));
  } else if (error !== undefined) lines.push(String(error));
  try {
    lines.push('', ...describe());
  } catch {
    lines.push('', `Browser: ${navigator.userAgent}`);
  }
  lines.push('', 'Reload the page to try again.');
  const panel = document.createElement('div');
  panel.className = 'error-panel';
  panel.textContent = lines.join('\n'); // as text: messages may contain anything
  document.body.appendChild(panel);
  document.documentElement.dataset.ready = 'error'; // for tools/shot.py
}

/** Catches errors nobody else caught. */
export function watchErrors(): void {
  window.addEventListener('error', (event) => showError('Something went wrong', event.error ?? event.message));
  window.addEventListener('unhandledrejection', (event) => showError('Something went wrong', event.reason));
}

/** A short message at the top of the screen (over the menus too), hidden after `ms` if given. */
let noticeTimer: ReturnType<typeof setTimeout> | undefined;

export function showNotice(text: string, ms?: number): void {
  // A new notice replaces the one on screen, and the old one's timer no longer hides it.
  clearTimeout(noticeTimer);
  let notice = document.querySelector<HTMLDivElement>('.notice');
  if (!notice) {
    notice = document.createElement('div');
    notice.className = 'notice';
    document.body.appendChild(notice);
  }
  notice.textContent = text;
  notice.hidden = false;
  if (ms) noticeTimer = setTimeout(() => (notice.hidden = true), ms);
}
