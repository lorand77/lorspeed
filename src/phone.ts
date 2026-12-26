/** What kind of device this is, and the full screen: only what phones and tablets need. */

/** Fingers are the main way to use this device (the Xbox's browser is never meant). */
export const touchFirst = () => navigator.maxTouchPoints > 0 && matchMedia('(pointer: coarse)').matches && !/Xbox/i.test(navigator.userAgent);

/** An iPhone or iPad (an iPad calls itself a Mac, but Macs have no touch screen). */
const apple = () => /iPhone|iPad|iPod/.test(navigator.userAgent) || (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1);

/** Opened from the Home Screen, without the browser's bars. */
const fromHomeScreen = () => matchMedia('(display-mode: standalone), (display-mode: fullscreen)').matches || (navigator as { standalone?: boolean }).standalone === true;

/** An iPhone in the browser: a page can't go full screen there, only from the Home Screen. */
export const needsHomeScreen = () => /iPhone|iPod/.test(navigator.userAgent) && !fromHomeScreen();

/** A phone held upright (style.css asks to turn it, with the same condition). */
export const heldUpright = matchMediaIfAny('(orientation: portrait) and (max-width: 600px) and (pointer: coarse)');

function matchMediaIfAny(query: string): { matches: boolean } {
  return typeof matchMedia === 'function' ? matchMedia(query) : { matches: false };
}

/** The Brave browser: it blocks motion sensors until the player allows them in its settings. */
export const isBrave = () => 'brave' in navigator;

/** Whether the game can fill the screen by itself (Android; on iPads a swipe down would end it). */
export const canFillScreen = () => touchFirst() && !apple() && typeof document.documentElement.requestFullscreen === 'function';

/**
 * Full screen, sideways. Browsers allow it only shortly after a tap; too late (the player was
 * asked something first), the next tap does it. Refused: the game goes on as it is.
 */
export function fillScreen(): void {
  if (!canFillScreen() || document.fullscreenElement || fromHomeScreen()) return;
  if (navigator.userActivation && !navigator.userActivation.isActive) {
    window.addEventListener('pointerup', fillScreen, { once: true });
    return;
  }
  document.documentElement
    .requestFullscreen({ navigationUI: 'hide' })
    .then(() => (screen.orientation as { lock?: (to: string) => Promise<void> }).lock?.('landscape'))
    .catch(() => {});
}
