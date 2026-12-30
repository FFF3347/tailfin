# Preview statique — Cloud Lab vol réel

Build Vite statique du lot « + Cloud Lab vol réel », servi depuis l'arbre du dépôt
(raw.githack épinglé au commit) sans déploiement Pages, pour ne pas écraser la
preview PR48 en attente de validation.

- `index.html` : entrée buildée, base `../` (résout vers `public/`).
- Chunks JS/CSS buildés : `public/assets/` (liste dans `preview-files.json`).
- Assets avion : fichiers déjà versionnés, aucun doublon. Les nuages du vol
  sont des objets 3D cotonneux dans la scène (profondeur réelle), sans moteur externe.

Régénérer : `node scripts/cloud-lab-preview.mjs` après tout changement de code,
puis re-vérifier le badge servi sur le nouveau SHA épinglé.

**À retirer avant fusion du lot** : ce dossier et les chunks listés dans
`preview-files.json`. Le build Pages normal n’en a pas besoin.
