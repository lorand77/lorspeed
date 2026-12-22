/**
 * Debugging switches from the URL: ?off=scenery,shadows,… leaves those parts out of the drawing.
 * For finding what breaks on a device without developer tools (the Xbox): try a few URLs, the
 * one that works names the culprit. Parts: terrain, road (with lines, posts, banners), scenery
 * (all of it) or cypresses, olives, vines, tufts, buildings (with walls and rails); baked (the
 * scenery's baked shadows); shadows,
 * casters (shadows on, nothing casts one), receivers (shadows on, nothing shows them), effects
 * (skid marks, smoke), aa (smoothed edges); split (no checkpoint time box), blur (no blurred
 * see-through backgrounds behind the HUD and menus), sound (no sound, the
 * sound engine stopped). And ?shadowtype=basic|vsm: other ways of
 * drawing shadows than the usual soft ones.
 */
const params = new URLSearchParams(globalThis.location?.search ?? '');
export const OFF: ReadonlySet<string> = new Set(params.get('off')?.split(',') ?? []);
export const SHADOW_TYPE = params.get('shadowtype');
