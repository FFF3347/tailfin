# Tailfin — GAME-DOCK public preview

Unofficial fork of [Felix Yang's Tailfin](https://github.com/felixpy/tailfin) at 7d5bdb3247928b423546cb9fff3300280b3b66c0. MIT source license and original third-party credits remain in this repository. No affiliation or endorsement implied.

The preview deliberately disables remote elevation, imagery, vector layers, geocoding, imagery previews and live streams. It uses Tailfin's original procedural fallback. Geography and detail are approximate or missing; image capture and atlas coverage may be unavailable. Not for real navigation. The normal local build is unchanged. No API keys or paid service are configured. The public bundle excludes atlas thumbnails and promotional imagery pending redistribution review.

Build: `VITE_PUBLIC_PREVIEW=1 pnpm exec vite build`. A full real-world hosted edition requires an appropriately licensed and sized map-data provider with aggregate quota management.
