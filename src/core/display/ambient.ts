/* core.display.ambient — Edition 05 ambient colour, as pure maths.
   Artwork lights the room around it: one dominant colour is computed ONCE from a
   tiny canvas sample (the DOM half lives in Watch/Discover), darkened here into a
   flat tint, and cached by artwork key so a swipe back never resamples. No live
   blur, no per-frame sampling — the CSS side is a flat field or a cheap radial
   wash at low opacity, and ambient is never a text background without a scrim. */
XR.define("core.display.ambient", [], function (): AmbientModule {
  "use strict";
  const MAX_CACHE = 128;
  const cache = new Map<string, string>();

  /** Average a sampled RGBA/RGB buffer, weighting saturated pixels up and
      near-black / near-white pixels down (they say "letterbox", not "artwork"). */
  function average(data: ArrayLike<number>, stride = 4): [number, number, number] {
    let r = 0, g = 0, b = 0, w = 0;
    const step = stride === 3 ? 3 : 4;
    for (let i = 0; i + 2 < data.length; i += step) {
      const pr = data[i], pg = data[i + 1], pb = data[i + 2];
      const mx = Math.max(pr, pg, pb), mn = Math.min(pr, pg, pb);
      const sat = mx - mn;
      const lum = 0.2126 * pr + 0.7152 * pg + 0.0722 * pb;
      /* weight: saturated mid-tone pixels dominate; flat black/white barely votes */
      const weight = 0.25 + (sat / 255) * 2 + (lum > 24 && lum < 232 ? 1 : 0.15);
      r += pr * weight; g += pg * weight; b += pb * weight; w += weight;
    }
    if (!w) return [18, 22, 32];
    return [Math.round(r / w), Math.round(g / w), Math.round(b / w)];
  }

  /** Darken a dominant colour into an ambient field value for --ambient. */
  function toAmbient(rgb: readonly number[]): string {
    const r = Math.max(0, Math.min(255, rgb[0] || 0));
    const g = Math.max(0, Math.min(255, rgb[1] || 0));
    const b = Math.max(0, Math.min(255, rgb[2] || 0));
    const lum = 0.2126 * r + 0.7152 * g + 0.0722 * b;
    /* pull toward a deep tint: keep hue, cap luminance so text scrims stay honest */
    const k = lum > 90 ? 90 / lum : 1;
    const dark = (v: number): number => Math.round(v * k * 0.55 + 6);
    return `rgb(${dark(r)} ${dark(g)} ${dark(b)})`;
  }

  function remember(key: string, value: string): string {
    if (!key) return value;
    if (cache.has(key)) cache.delete(key);
    cache.set(key, value);
    while (cache.size > MAX_CACHE) cache.delete(cache.keys().next().value as string);
    return value;
  }
  function recall(key: string): string {
    if (!key || !cache.has(key)) return "";
    const v = cache.get(key) as string;
    cache.delete(key); cache.set(key, v);   // LRU touch
    return v;
  }
  function ambientFor(key: string, data: ArrayLike<number>, stride = 4): string {
    const hit = recall(key);
    if (hit) return hit;
    return remember(key, toAmbient(average(data, stride)));
  }
  return { average, toAmbient, ambientFor, remember, recall, cacheSize: (): number => cache.size, MAX_CACHE };
});
