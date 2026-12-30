// Static preview of the Cloud Lab live-sky lot, servable from the repo tree
// (raw.githack pinned to a commit) without any Pages deployment, so the
// PR48 preview deployment stays untouched.
//
// Layout produced:
//   public/cloud-lab-vol-reel/index.html  built entry, base '../'
//   public/assets/<chunk>.js|css          built chunks (UTF-8 text only)
// From public/cloud-lab-vol-reel/, '../' resolves to public/, so runtime
// assets (../assets/aircraft/…) and ../sw.js all resolve inside the
// committed tree at any pinned SHA. (Profondeur réelle lot: the
// flight clouds are in-scene objects; the vendored Cloud Lab engine
// under ../cloud-lab-test/ only serves the isolated test page.)
//
// Binary build assets (Draco WASM) are inlined as base64 via
// TAILFIN_PREVIEW_INLINE=1 so every committed preview file is UTF-8 text.
//
// REMOVE before merging this lot: public/cloud-lab-vol-reel/ and the chunk
// files listed in public/cloud-lab-vol-reel/preview-files.json. The normal
// Pages build does not need them.
import { execFileSync } from 'node:child_process';
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { join } from 'node:path';

const root = new URL('..', import.meta.url).pathname;
const outDir = join(root, 'dist-cloud-lab-preview');
const previewDir = join(root, 'public/cloud-lab-vol-reel');
const manifestPath = join(previewDir, 'preview-files.json');

// Drop chunks from the previous preview build so stale hashes never ship.
// This must happen BEFORE the Vite build: Vite copies public/ into the
// output, so deleting afterwards would copy the stale chunks straight
// back from dist and they would accumulate on every regeneration.
if (existsSync(manifestPath)) {
  for (const file of JSON.parse(readFileSync(manifestPath, 'utf8')).files) {
    rmSync(join(root, 'public', file), { force: true });
  }
}

execFileSync(
  process.execPath,
  [
    join(root, 'node_modules/vite/bin/vite.js'),
    'build',
    '--base=./',
    '--outDir',
    'dist-cloud-lab-preview',
    '--emptyOutDir',
  ],
  {
    cwd: root,
    stdio: 'inherit',
    env: { ...process.env, TAILFIN_PREVIEW_INLINE: '1' },
  },
);

mkdirSync(previewDir, { recursive: true });

const builtAssets = readdirSync(join(outDir, 'assets')).filter((name) =>
  statSync(join(outDir, 'assets', name)).isFile(),
);
const binary = builtAssets.filter((name) => !/\.(js|css)$/.test(name));
if (binary.length > 0) {
  throw new Error(
    'Preview build emitted non-text assets (inline limit not applied?): ' + binary.join(', '),
  );
}

const files = [];
for (const name of builtAssets) {
  copyFileSync(join(outDir, 'assets', name), join(root, 'public/assets', name));
  files.push('assets/' + name);
}
// Vite only supports './' as a relative base; the preview entry sits one
// level deeper (public/cloud-lab-vol-reel/), so point its asset references
// one level up. Runtime asset URLs do the same via appBaseUrl().
const indexHtml = readFileSync(join(outDir, 'index.html'), 'utf8')
  .replaceAll('./assets/', '../assets/')
  .replaceAll('./tailfin', '../tailfin');
writeFileSync(join(previewDir, 'index.html'), indexHtml);

const index = indexHtml;
if (!index.includes('../assets/')) {
  throw new Error('Preview index.html does not reference ../assets/ — base is wrong.');
}
const badgeFound = files.some((file) =>
  readFileSync(join(root, 'public', file), 'utf8').includes(
    '+ Cloud Lab vol réel · profondeur réelle',
  ),
);
if (!badgeFound) {
  throw new Error('Badge "+ Cloud Lab vol réel · profondeur réelle" not found in built chunks.');
}

writeFileSync(
  manifestPath,
  JSON.stringify({ generatedBy: 'scripts/cloud-lab-preview.mjs', files }, null, 2) + '\n',
);
writeFileSync(
  join(previewDir, 'README.md'),
  [
    '# Preview statique — Cloud Lab vol réel',
    '',
    "Build Vite statique du lot « + Cloud Lab vol réel », servi depuis l'arbre du dépôt",
    '(raw.githack épinglé au commit) sans déploiement Pages, pour ne pas écraser la',
    'preview PR48 en attente de validation.',
    '',
    '- `index.html` : entrée buildée, base `../` (résout vers `public/`).',
    '- Chunks JS/CSS buildés : `public/assets/` (liste dans `preview-files.json`).',
    '- Assets avion : fichiers déjà versionnés, aucun doublon. Les nuages du vol',
    '  sont des objets 3D dans la scène (profondeur réelle), sans moteur externe.',
    '',
    'Régénérer : `node scripts/cloud-lab-preview.mjs` après tout changement de code,',
    'puis re-vérifier le badge servi sur le nouveau SHA épinglé.',
    '',
    '**À retirer avant fusion du lot** : ce dossier et les chunks listés dans',
    '`preview-files.json`. Le build Pages normal n’en a pas besoin.',
    '',
  ].join('\n'),
);

const totalBytes = files.reduce(
  (sum, file) => sum + statSync(join(root, 'public', file)).size,
  statSync(join(previewDir, 'index.html')).size,
);
console.log(
  `Cloud Lab preview: ${files.length} chunks + index.html, ${(totalBytes / 1e6).toFixed(2)} MB text.`,
);
console.log('Serve the repo root over HTTP and open public/cloud-lab-vol-reel/index.html');
