<h1 align="center">
  <picture>
    <source media="(prefers-reduced-motion: reduce)" srcset="docs/media/tailfin-still.webp">
    <source type="image/avif" srcset="docs/media/tailfin.avif">
    <img src="docs/media/tailfin.webp" width="100%" alt="Tailfin · A world flight simulator for the browser">
  </picture>
</h1>

> 🇫🇷 **Fork personnel de Tailfin — une base open source enrichie et adaptée par FFF3347.** Le simulateur original a été créé par [Felix Yang](https://github.com/felixpy). Ce dépôt conserve son attribution et sa licence MIT ; il présente également les évolutions et ajouts propres à cette version.
>
> **À propos de cette édition :** sélecteur de départ centré sur la France et ses territoires, améliorations de commandes et d’ergonomie, prise en charge enrichie des manettes, ajout du Mirage 2000 et de son affichage Mach, ainsi qu’un cache persistant des ressources statiques. Cette liste décrit les personnalisations apportées à ce Fork, sans revendiquer la paternité du socle original.
>
> 🔗 [Projet original](https://github.com/felixpy/tailfin) · [Version personnalisée en ligne](https://fff3347.github.io/tailfin/) · [Détail des différences](FORK.md)

## État de cette édition au 28/12/2026

- **Publié (`main`) :** PR n°47 fusionnée le 27/12/2026 — Mirage 2000 détaillé (extérieur et cockpit procédural) validé sur iPhone, départ de Pau, nuages légers sur iPhone et volumétriques sur PC avec protection anti-écran-noir, virages arcade couplés à l'inclinaison. C'est cette version que sert GitHub Pages.
- **En attente de test iPhone :** PR n°48 (brouillon, branche `feat/nuages-iphone-hybrides`) — vrais nuages hybrides sur iPhone, en preview. Non fusionnée : le test sur iPhone décidera, et aucun push sur `main` ne doit écraser cette preview avant le test (tout push sur `main` redéploie Pages).
- **En attente de validation :** PR n°49 (brouillon, branche `feat/soutien-paypal`) — lien de soutien PayPal discret au pied du menu. Non fusionnée.
- **Conservé hors publication :** branche `fix/cockpit-vivant-apres-publication` — cockpit vivant (écrans temps réel, HUD verrière invisible) retiré de la version publiée par la PR n°47, à tester avant toute fusion.
- **Anciennes PR nuages encore ouvertes :** n°42, n°43 et n°45, non touchées en attendant l'arbitrage après le test de la PR n°48.

<p align="center">
  <a href="https://github.com/FFF3347/tailfin/actions"><img alt="Actions" height="20" src="https://img.shields.io/github/actions/workflow/status/FFF3347/tailfin/ci.yml?branch=main&label=CI&logo=githubactions&logoColor=white"></a>
  <a href="docs/architecture.md"><img alt="WebGPU · Three.js" src="https://img.shields.io/badge/WebGPU-Three.js-267494?logo=threedotjs" height="20"></a>
  <a href="tsconfig.json"><img alt="TypeScript · strict" src="https://img.shields.io/badge/TypeScript-strict-3178c6?logo=typescript&logoColor=white" height="20"></a>
  <a href="LICENSE"><img alt="MIT" src="https://img.shields.io/github/license/FFF3347/tailfin?label=License&color=536a7c" height="20"></a>
</p>

<p align="center">
  <strong>🇺🇸&nbsp; English</strong>
  &nbsp; · &nbsp;
  <a href="README.zh-CN.md">🇨🇳&nbsp; 简体中文</a>
</p>

**Tailfin is a WebGPU flight simulator for the browser.** Follow a ridge in the Swiss Alps, circle a hot spring in Yellowstone or watch Manhattan light up at dusk. Explore 322 destinations, change the weather and take photographs from seven camera views.

Tailfin is built for sightseeing and aerial photography, with assisted controls that make it easy to get started. It isn't suitable for flight training.

## First flight

### AI agent

Paste this into Codex, Claude Code, or another AI coding agent.

```text
Install any missing prerequisites for https://github.com/FFF3347/tailfin, run this personalized Tailfin fork locally and open it in Chrome.
```

### Manual setup

You'll need [Git](https://git-scm.com/install/), [Node.js](https://nodejs.org/en/download) (24 recommended, or 22.22+) and [pnpm](https://pnpm.io/installation). We recommend [fnm](https://github.com/Schniz/fnm) for managing Node.js versions.

Run these commands in Command Prompt on Windows or in a terminal on macOS or Linux.

```sh
git clone https://github.com/FFF3347/tailfin.git
cd tailfin
pnpm install
pnpm dev
```

Leave the terminal running. Open the address it prints (usually [localhost:5173](http://localhost:5173/)) in desktop [Chrome](https://www.google.com/chrome/) with WebGPU and hardware acceleration enabled. Aircraft and sounds are included. Maps stream over the internet as you fly.

Autopilot is already flying over the Jungfrau. Press <kbd>2</kbd> to enter the flight deck, drag to look around, then press <kbd>K</kbd> to take your first photograph.

Press <kbd>Esc</kbd> to open the flight menu. On a phone, use the **Menu** shortcut at the top of the flight view. The globe switches between 13 interface languages. In **Graphics**, leave quality on automatic or pick a fixed preset. **Low performance** reduces the render resolution and cloud detail to ease the GPU load on less powerful devices. The FPS readout shows the renderer’s current frame rate.

> **Please don’t host Tailfin publicly with the default settings.** Some map data and place searches rely on free public services. Traffic from multiple players can strain providers’ servers and bandwidth, exceed [usage limits](docs/third-party.md) and disrupt service for others.

## Browser compatibility

Tailfin requires WebGPU. For the most reliable experience, use a current desktop Chrome or Edge browser with hardware acceleration enabled. iPhone and iPad Safari support remains experimental: some devices can return to the menu during flight startup and fail on a subsequent launch. The Apple-mobile startup path skips eager scene precompilation, but the live scene still uses the full rendering pipeline; this workaround does not guarantee stable iOS support. See [browser support and troubleshooting](docs/browser-support.md).

## Destinations

With the local server running, select a photograph to fly over **Lofoten**, **Yellowstone** or **Manhattan**.

In the launch screen, the interactive map helps choose a starting point in metropolitan France. Selecting a French overseas destination switches the preview to a world map and places a marker at its geographic coordinates. The France outline includes Corsica; overseas destinations remain available through the territory presets and place search.

<p align="center">
  <a href="http://localhost:5173/?flight=tf:version=1;landmark=lofoten-islands"><img src="public/assets/atlas/europe/lofoten-islands.webp" width="32%" alt="Fly the coast of Lofoten, Norway"></a>
  <a href="http://localhost:5173/?flight=tf:version=1;landmark=yellowstone-spring"><img src="public/assets/atlas/north-america/yellowstone-spring.webp" width="32%" alt="Fly over Grand Prismatic Spring, Yellowstone"></a>
  <a href="http://localhost:5173/?flight=tf:version=1;landmark=new-york-manhattan"><img src="public/assets/atlas/north-america/new-york-manhattan.webp" width="32%" alt="Fly over Lower Manhattan, New York"></a>
</p>

Choose **Esc → Flyby → Share** to send a friend your view. They can paste the entire message, including `#Tailfin`, into **Flyby → Import**, check the preview and select **Fly here**. [See what travels with a flight](docs/sharing.md).

## Controls

**Flight model** · You start in the air. Assisted controls limit pitch and bank, and terrain protection keeps you above the ground. Extending the flaps lowers the minimum and maximum speeds. Landing gear animations don't affect handling. Tailfin doesn't simulate takeoffs, landings, crashes, stalls or spins.

In **Aircraft → Livery studio**, rotate the aircraft, choose a paint scheme and edit the airline and social handles. Each aircraft remembers its own finish. On the C-17, the tail emblem also appears on the parachutes. Custom names use the first and last initials, or the first two characters of a single word.

Tap to make small corrections. Hold to keep turning or pitching. When you let go, **Auto-level** returns the aircraft to level flight. Turn it off in **Flight** to hold your attitude.

| Action                       | Keyboard & mouse                                      | Standard gamepad                                        |
| ---------------------------- | ----------------------------------------------------- | ------------------------------------------------------- |
| Pitch up / down              | <kbd>W</kbd> <kbd>S</kbd> / <kbd>↑</kbd> <kbd>↓</kbd> | <kbd>LS</kbd> <kbd>↓</kbd> <kbd>↑</kbd>                 |
| Roll left / right            | <kbd>A</kbd> <kbd>D</kbd> / <kbd>←</kbd> <kbd>→</kbd> | <kbd>LS</kbd> <kbd>←</kbd> <kbd>→</kbd>                 |
| Yaw left / right             | <kbd>Q</kbd> <kbd>E</kbd>                             | <kbd>LB</kbd> <kbd>RB</kbd> / <kbd>←</kbd> <kbd>→</kbd> |
| Increase / decrease throttle | <kbd>=</kbd> <kbd>-</kbd>                             | <kbd>RT</kbd> <kbd>LT</kbd>                             |
| Level aircraft               | <kbd>L</kbd>                                          | —                                                       |
| Autopilot                    | <kbd>P</kbd>                                          | <kbd>A</kbd>                                            |
| Landing gear                 | <kbd>G</kbd>                                          | <kbd>X</kbd>                                            |
| Flaps                        | <kbd>X</kbd>                                          | <kbd>B</kbd>                                            |
| Aircraft-specific animation  | <kbd>V</kbd>                                          | <kbd>D-pad</kbd> <kbd>↓</kbd>                           |
| Change view                  | <kbd>1–7</kbd>                                        | <kbd>Y</kbd>                                            |
| Look around                  | <kbd>Drag</kbd>                                       | <kbd>RS</kbd>                                           |
| Reset                        | <kbd>R</kbd>                                          | —                                                       |

Pull the left stick (LS) back to raise the nose. Push it forward to lower the nose. Use the right stick (RS) to look around. On touchscreens, use the on-screen directional pad for pitch and roll, with separate throttle, rudder and level controls. Hold a control to keep applying input; release it to stop. On fixed-gear aircraft the landing gear shortcuts also cycle the flaps.

Open **Flight → Shortcuts** to see what <kbd>V</kbd> or D-pad down does on your aircraft.

- **An-225 Mriya** carries Buran on its back. Press once to ignite its engines on the carrier. Buran separates, clears the tail and pitches up toward 100 km while you keep flying the An-225. Once the tracking shot ends, press again to restore Buran without restarting the flight. The [ferry configuration](docs/assets.md#an-225-and-buran-visual-references) is historical. The air launch is fictional.
- **C-17** drops twelve relief bundles. The loads keep falling after the shot. Once out of view, they clear beyond 12 km from the aircraft or after 30 seconds on the ground. The cockpit displays beside the autopilot panel show the door, ramp and bundles left on board.

On autopilot, the camera follows the action and returns to your view. Press <kbd>Space</kbd> to pause, then drag or zoom to frame a photo. Press <kbd>Space</kbd> again to resume. Changing the view ends the tracking shot. For a fixed camera, turn off **Follow aircraft actions** in **Flight**.

- **Camera** · <kbd>1</kbd>–<kbd>5</kbd> aircraft views, <kbd>6</kbd> landmark lens, <kbd>7</kbd> landmark chase. Drag to look around and scroll to zoom.
- **Conditions** · <kbd>M</kbd> changes weather and <kbd>T</kbd> changes time. **Weather & time** lets you soften lightning flashes.
- **Sound** · Click or press a key to hear the engines. Press <kbd>B</kbd> for music or a live station.
- **Display** · <kbd>H</kbd> flight information, <kbd>F</kbd> full screen, <kbd>Space</kbd> pause.

## Photography

Press <kbd>K</kbd> for a clean frame. In a storm, <kbd>Shift</kbd> + <kbd>K</kbd> arms or cancels the lightning shutter. Open **Album** to revisit a view, download originals or make a four-photo collage. **Esc → Local storage** shows estimated sizes and lets you clear map tiles independently. Export photos before clearing browser data.

To recreate a shot, try a [camera plan](docs/recording.md#camera-plans). Each example sets the aircraft, light and camera movement. The recorder checks map coverage before saving each frame.

## Contributing

[Share a flyby](https://github.com/felixpy/tailfin/issues/new?template=flyby.yml) with a photograph and a flight code, [report a bug](https://github.com/felixpy/tailfin/issues/new?template=bug.yml) or [suggest a feature](https://github.com/felixpy/tailfin/issues/new?template=idea.yml).

Read the [contribution guide](CONTRIBUTING.md), see how to [add aircraft and activities](docs/architecture.md) or [build a model](docs/assets.md).

Please follow the [code of conduct](CODE_OF_CONDUCT.md) and [report security issues privately](SECURITY.md).

## Contributors

Thank you to everyone who builds, tests and translates Tailfin, including the original project contributors and the people improving this fork. See [the original Tailfin project](https://github.com/felixpy/tailfin) for its upstream contributor history.

[![View Tailfin contributors on GitHub](https://raw.githubusercontent.com/felixpy/tailfin/refs/heads/codex/contributors/contributors.svg)](https://github.com/felixpy/tailfin/graphs/contributors)

## Star History

<a href="https://www.star-history.com/?repos=felixpy%2Ftailfin">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="https://api.star-history.com/chart?repos=felixpy/tailfin&type=date&theme=dark&legend=top-left">
    <img src="https://api.star-history.com/chart?repos=felixpy/tailfin&type=date&legend=top-left" alt="GitHub stars over time for Tailfin" width="100%">
  </picture>
</a>

## Credits and license

**Original project:** [Tailfin by Felix Yang](https://github.com/felixpy/tailfin) · [𝕏 @gofelixpy](https://x.com/gofelixpy).

**Fork and personal additions:** maintained by [FFF3347](https://github.com/FFF3347). This repository is an unofficial community/personal fork. It is not affiliated with, endorsed by, or maintained by the original author. Original copyright notices, the [MIT license](LICENSE), and third-party credits remain applicable. See [FORK.md](FORK.md) for the scope of the changes and attribution details.

[Changelog](CHANGELOG.md)

Map data from OpenFreeMap, © OpenMapTiles and [©&nbsp;OpenStreetMap&nbsp;contributors](https://www.openstreetmap.org/copyright). Imagery © Esri and its providers, EOX. Terrain Tiles on AWS. Night lights from NASA GIBS. See [data and audio credits](docs/third-party.md).

For recreation only. Terrain, weather and instruments are approximations. Never use Tailfin for real navigation.
