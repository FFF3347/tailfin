# Tailfin + Cloud Lab test

Page de test autonome et isolée : elle ne modifie ni le simulateur Tailfin, ni la preview
nuages en attente de validation. Elle sert à juger, en mobilité / Tactile, l'aspect et la
fluidité d'une traversée de nuages volumétriques WebGL2 avant toute intégration éventuelle.

## Attribution (MIT)

- **Cloud Lab** — Copyright (c) 2026 **Lovis Odin** — licence MIT, texte complet dans
  [`LICENSE-cloud-lab.txt`](LICENSE-cloud-lab.txt).
- Source : https://github.com/lovisdotio/cloud-lab
  commit `ca81df11147cdfc32b9a65cac83fc8c7dc6e5ba3`.
- `engine/` est copié **sans modification** depuis le dépôt amont (y compris `cells.dat`,
  3 538 944 octets, et son `README.md` d'origine) ; seul ajout : `engine/LICENSE`, copie du
  texte MIT ci-dessus, pour que le dossier du moteur soit auto-suffisant s'il est repris seul.
  Zéro dépendance, aucun appel réseau externe : le moteur charge seulement ses fichiers
  voisins (`*.glsl`, `cells.dat`).
- `camera.mjs` et `experiences.mjs` viennent de `examples/` amont, avec en-tête d'attribution ;
  seule adaptation : les chemins d'import (`../engine/` → `./engine/`).
- `index.html` est la page Tailfin de test : badge « + Cloud Lab test », DIAG FPS, qualité 0
  (mouvement), résolution de canvas réduite et adaptative selon les FPS mesurés (fenêtre de
  mesure réinitialisée à chaque reprise, redémarrage, retour au premier plan et
  redimensionnement, pour ne pas baisser la résolution à tort après une pause), boutons
  inactifs pendant le chargement, repli affiché si WebGL2 est absent, si le contexte graphique
  est perdu ou si le rendu échoue.

## Lancer le test

Servir le dépôt en HTTP (les modules ES et `cells.dat` ne se chargent pas en `file://`), puis
ouvrir `public/cloud-lab-test/index.html`. Après un build Vite, la page est copiée telle quelle
dans `dist/cloud-lab-test/index.html`.

## À observer pendant 2–3 minutes

1. Aspect des nuages comparé à la preview nuages actuelle (PR48).
2. FPS affichés dans le DIAG, et résolution adaptative choisie.
3. Fluidité pendant la traversée (à-coups, voile temporel, bords fins).
4. Chauffe de l'appareil et tenue dans la durée.
