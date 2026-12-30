/**
 * Base URL for same-origin static assets.
 *
 * Normal builds use the Vite base ('/' locally, '/tailfin/' on Pages).
 * The committed static preview (public/cloud-lab-vol-reel/, built with
 * base './' by scripts/cloud-lab-preview.mjs) is nested one level under
 * public/, so its assets live one level up: '../assets/…',
 * '../cloud-lab-test/…', '../sw.js'. Detecting that exact preview path
 * keeps the preview servable from the repo tree at a pinned commit
 * without a Pages deployment.
 */
export function appBaseUrl(): string {
  if (typeof location !== 'undefined' && location.pathname.includes('/cloud-lab-vol-reel/')) {
    return '../';
  }
  return import.meta.env.BASE_URL;
}

export function withBaseUrl(path: string): string {
  if (!path || /^(?:[a-z][a-z\d+.-]*:|\/\/)/i.test(path)) return path;
  const base = appBaseUrl();
  return path.startsWith(base) ? path : base + path.replace(/^\/+/, '');
}
