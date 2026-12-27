/**
 * The Terms & Privacy screen's texts. Each exists once, as a page of its own (public/privacy.html,
 * public/terms.html), readable without the game; the menus show the same page's <main>, without
 * the parts marked data-page (its heading and links to other pages).
 */
export const LEGAL = { terms: 'Terms of Service', privacy: 'Privacy Policy' } as const;
export type LegalPage = keyof typeof LEGAL;
export const LEGAL_PAGES = Object.keys(LEGAL) as LegalPage[];

const texts = new Map<LegalPage, string>();

/** The page a link leads to, if it is one of the two. */
export const legalPageOf = (href: string | null) => LEGAL_PAGES.find((p) => href === `/${p}.html`);

/** A page's text as HTML, if it has been loaded. */
export const legalText = (page: LegalPage) => texts.get(page);

/** Loads a page's text for legalText; false if it can't be had now. */
export async function loadLegal(page: LegalPage): Promise<boolean> {
  try {
    const res = await fetch(`/${page}.html`);
    const main = res.ok ? new DOMParser().parseFromString(await res.text(), 'text/html').querySelector('main') : null;
    if (!main) return false;
    for (const e of main.querySelectorAll('[data-page]')) e.remove();
    texts.set(page, main.innerHTML);
    return true;
  } catch {
    return false;
  }
}
