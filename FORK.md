# Tailfin — fork personnel de FFF3347

Ce dépôt est un **Fork non officiel** du simulateur open source [Tailfin](https://github.com/felixpy/tailfin), créé par [Felix Yang](https://github.com/felixpy).

- Dépôt d'origine : https://github.com/felixpy/tailfin
- Fork personnalisé : https://github.com/FFF3347/tailfin
- Démo : https://fff3347.github.io/tailfin/
- Licence du projet source : MIT (voir [LICENSE](LICENSE))

## Intention

Conserver le moteur et les apports du projet original, tout en développant une variante personnelle avec ses propres choix d'ergonomie, d'appareils, de commandes et de distribution. Ce Fork n'est ni une réécriture complète ni une publication officielle de l'auteur initial.

## Personnalisations identifiées dans cette version

- Expérience de lancement adaptée à la France : un seul menu de démarrage (carte, recherche de lieux, territoires ultramarins, avion, météo, qualité), départ à 1 500 m au-dessus du niveau de la mer — relevé automatiquement au-dessus du relief — avec proposition de départ au-dessus de l'aéroport le plus proche (données OurAirports embarquées). Le menu d'origine reste le menu en vol (bouton Menu, Échap, START manette) et ne s'ouvre plus automatiquement au lancement.
- Améliorations de navigation dans les menus et des commandes à la manette, dont le bouton START des manettes Xbox pour ouvrir le menu commun.
- Ajout du Mirage 2000 avec cellule procédurale dédiée aux proportions réelles (14,36 m × 9,13 m, aile delta basse, entrées d'air latérales), aperçu cohérent entre menu, hangar et vol, commandes de surfaces mobiles, profil de vol supersonique et indicateur Mach.
- Mise en place d'un cache persistant des ressources statiques pour améliorer les chargements répétés.
- Préparation d'une distribution autonome sur GitHub Pages et d'une intégration dans GAME-DOCK.

- Version du 27/12/2026 : stabilité iPhone budget mémoire réduit, nuages volumétriques PC anti-écran-noir, virages arcade couplés à l'inclinaison, Mirage détaillé extérieur/cockpit procédural, flamme de postcombustion sobre. Reste connu : dôme bleu cockpit et écrans figés à corriger.

Cette liste évoluera avec les changements effectivement fusionnés dans le Fork. Les fonctions et composants hérités du projet d'origine restent attribués à leurs auteurs respectifs.

## Attribution et réutilisation

Le code original reste soumis à la licence MIT et aux mentions de copyright conservées dans le dépôt. Les bibliothèques, données cartographiques, sons, images et autres ressources tierces conservent leurs licences et conditions propres : voir [docs/third-party.md](docs/third-party.md).

Le nom Tailfin et le travail de Felix Yang sont cités pour identifier le projet d'origine. Ce Fork n'implique aucune affiliation, approbation ou validation par l'auteur original.

## Principes de maintenance

- Préserver les crédits, licences et avis de copyright existants.
- Identifier clairement les ajouts spécifiques à ce Fork dans les commits et la documentation.
- Éviter de réécrire les commentaires techniques hérités lorsqu'ils décrivent correctement le comportement du code source.
- Mettre à jour les commentaires lorsqu'une modification change réellement le fonctionnement décrit.
- Ne pas présenter une fonctionnalité comme personnalisée tant que son ajout n'est pas vérifié dans l'historique du dépôt.
