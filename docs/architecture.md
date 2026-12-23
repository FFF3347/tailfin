# Architecture

[FlightDeck](../src/app/FlightDeck.tsx) translates a pilot’s choices into [commands](../src/contracts.ts). [createFlight](../src/app/create-flight.ts) owns one viewport and one simulation clock. An interactive frame and a [recorded frame](recording.md) use the same update path.

## Viewport and render lifecycle

[ThreeWebGPUViewport](../src/engine/three/ThreeWebGPUViewport.tsx) owns the WebGPU renderer, initialization, device-loss reporting, resize handling, animation-frame loop and teardown. [FlightDeck](../src/app/FlightDeck.tsx) supplies the setup callback; [createFlight](../src/app/create-flight.ts) builds the atmosphere, terrain, aircraft fleet and flight pipeline.

[createFlightPipeline](../src/app/flight-pipeline.ts) renders the scene into a color-and-depth pass, composites volumetric clouds, adds bloom and applies FXAA. The flight setup reaches 90% before GPU scene preparation is necessarily complete. It then prepares city lighting and clouds and performs the first pipeline render. The normal animation loop starts after setup resolves. A 90% progress indicator therefore does not mean that all GPU work has finished.

On Apple mobile browsers, [device detection](../src/engine/three/device-capabilities.ts) skips the eager `renderer.compileAsync()` step because it can stall on iOS WebGPU. The first live render still compiles and executes the full scene pipeline on demand; city lighting, cloud compositing, bloom, FXAA and scene resources are not removed by this workaround. Treat this as a compatibility mitigation, not proof of stable iPhone/iPad support. See [browser support](browser-support.md) for the current known limitation.

## One flight step

1. The [session](../src/gameplay/session.ts) steps every actor. Only the controlled actor receives flight input and owns the camera. Its geographic position advances the current activity. A zero-duration step can redraw a paused view.
2. The [motion model](../src/simulation/flight-model.ts) advances in metres and radians. East is +X, up is +Y and north is −Z. The [scene adapter](../src/simulation/flight-dynamics.ts) translates motion into control surfaces, instruments and camera movement.
3. [Terrain](../src/world/streaming/atlas-streamer.ts) recentres the local frame as the aircraft moves. An origin shift preserves the world positions of other actors. A teleport starts a new flight context and ends the activity.
4. Sky, terrain, sound and aircraft share the same conditions. Keep camera motion continuous across a turn. A deliberate cut invalidates the cloud history so the previous view cannot bleed into the next one.

## Rendering quality and performance

The [flight quality budget](../src/engine/core/flight-quality.ts) defines the screen and cloud-pass budgets for the `performance`, `balanced`, `high` and `ultra` presets. The **Low performance** preset is intended for devices with limited GPU headroom: it caps the display pixel budget at 900,000, constrains device-pixel ratio to 0.7–0.85 and reduces cloud sampling (`scale: 0.35`, 512 raw samples and 1,024 resolve samples). These are rendering-quality trade-offs; they do not change the flight model or simulation clock. **Auto** remains a separate adaptive quality choice based on measured frame times. The flight HUD’s FPS indicator subscribes to the existing [telemetry store](../src/engine/core/telemetry.ts), rather than running its own animation loop. Apple mobile devices start directly in the performance preset, allocate the renderer at a capped 0.85 DPR without MSAA, and use compact near/far cloud voxel caches (about one eighth of the desktop voxel count per cascade) to reduce startup GPU allocation and compute pressure.

## Geographic launch map

The launch screen uses two geographic views. [FranceLaunchMap](../src/ui/FranceLaunchMap.tsx) displays metropolitan France and Corsica using a detailed Natural Earth 1:50m coastline. The outlines are stored as compact SVG geometry in [map-geometry](../src/ui/map-geometry.ts); the source country dataset is public domain. The same longitude/latitude projection drives both the drawn outline and the selected-position marker, so the marker and map-click hit testing stay aligned. A small edge tolerance keeps coastal points selectable despite the simplified SVG outline.

When the selected French territory is outside metropolitan France, [LaunchScreen](../src/ui/LaunchScreen.tsx) switches to [WorldLaunchMap](../src/ui/WorldLaunchMap.tsx). The world view uses Natural Earth 1:110m country outlines and an equirectangular longitude/latitude projection. Its marker is calculated directly from the selected destination coordinates and includes the destination name and coordinates. This is a contextual overview for overseas selections; metropolitan map clicks remain handled by the France view.

The classification is based on [france-launch](../src/navigation/france-launch.ts): `isMetropolitanCoordinate` checks the detailed metropolitan polygon (including Corsica), while `isFrenchCoordinate` separately validates the supported French overseas territory bounds for coordinate and place search. The launch screen persists the selected location as before; the map switch does not change flight initialization, heading or recommended altitude.

## Persistent browser cache

[The service worker](../public/sw.js) caches successful same-origin files under the `/assets/` tree with a cache-first policy. This keeps aircraft models, textures and other static resources available between visits, including offline after the first successful download. The cache is bounded to 500 entries and trims older entries when it grows beyond that limit. Its versioned name (`tailfin-static-assets-v1`) is deliberately separate from map storage; bump the version when changing cache invalidation policy.

The [tile disk cache](../src/platform/storage/tiles.ts) remains responsible for downloaded elevation and satellite tiles. It uses Cache Storage too, but has its own 2,400-entry limit and pruning policy. Dynamic weather, navigation responses and application HTML are not cached by the service worker, so updates and live data are not hidden behind stale responses. Storage quota failures and unsupported/private browsing contexts fall back to ordinary network loading without blocking the simulator.

The service worker is registered at the Vite base path, so the same code works on local root hosting and the `/tailfin/` GitHub Pages deployment. Its first installation controls subsequent asset requests; resources already fetched before activation are cached when next requested.

## Choosing an extension point

- **Paint only.** Add a [scheme](../src/config/liveries.catalog.ts) to the compatible [fleet entries](../src/config/fleet.catalog.ts). The first scheme is the default.
- **Aircraft variant.** Give it a stable fleet ID and reuse the [assembly and controls](../src/aircraft/registry.ts) when the asset contract matches. A different mesh hierarchy or UV layout calls for a [new adapter](../src/aircraft/runtime.ts). See [registry tests](../tests/vehicle-registry.test.ts).
- **Aircraft action.** Give the [fleet entry](../src/config/fleet.catalog.ts) and its [action](../src/aircraft/runtime.ts) the same ID. The action ID supplies the default command. When the next press has a different effect, return its command from `status()` so the menu and shortcuts reflect the same state. Supply the command and busy labels together in each language. A single keyboard, gamepad or menu press reaches the active aircraft. Advance the action on simulation time, keep detached objects in its world group and reproject them on an origin shift. See the [C-17 sequence](../src/aircraft/models/c17/airdrop.ts) and [pause, clearance and reset tests](../tests/c17-action.test.ts).
- **Flight physics.** Tune a [profile](../src/config/flight-profiles.ts) for changes to speed or handling. Add a [solver](../src/simulation/flight-model.ts) when the equations of motion change. See [motion tests](../tests/motion-model.test.ts).
- **Gameplay.** Use an [activity](../src/gameplay/timed-course.ts) to score the current flight. Add a [session actor](../src/gameplay/session.ts) when a second body needs its own position, lifetime or control handoff. See [session tests](../tests/gameplay.test.ts).
- **Places.** Use a [catalog entry](../src/navigation/global-landmarks.catalog.ts) for a new destination. Add a [dedicated model](../src/world/landmarks/landmark-models.ts) when mapped footprints miss a defining part of the skyline.

## Boundaries

The [fleet](../src/config/fleet.catalog.ts) describes available cameras, sound, paint and dynamics. The active airframe owns its GPU resources. A preview holds a separate lease so closing the hangar cannot retire the aircraft in flight.

The [cloud pass](../src/atmosphere/clouds/cloud-raymarch-shader.ts) integrates the bank behind the aircraft so a moving wing never cuts a hole in the next frame’s history. The [composite](../src/atmosphere/clouds/cloud-composite-shader.ts) uses the current surface depth to estimate how much mist lies between the camera and the hull. It identifies nearby aircraft surfaces using a sphere sized to the active model, so detached objects outside that sphere follow ordinary scene depth.

The [weather volume](../src/atmosphere/clouds/cloud-volume.ts) draws on [Cloud Lab’s lighting cache](https://github.com/lovisdotio/cloud-lab/blob/main/engine/bake.glsl) and [scattering model](https://github.com/lovisdotio/cloud-lab/blob/main/engine/trace.glsl). It stores broad lighting in two moving grids. [Cloud motion](../src/atmosphere/clouds/cloud-motion.ts) deforms the sampling coordinates on the simulation clock, keeping the grids reusable. Above a megapixel, the [ray sampler](../src/atmosphere/clouds/cloud-sampling.ts) can cover alternating columns on consecutive frames. Cuts, fast turns, lightning and nearby fog restore full sampling. The contact sensor samples the two largest detail scales. See the [replay checks](recording.md) for wing ghosting and GPU timings.

[Airdrop motion](../src/gameplay/airdrop.ts) integrates the inherited velocity, descent and wind drift in simulation time. Each load can settle at terrain or sea level. Each airborne load can retire beyond 12 km from the aircraft. On landing, the load stays for at least 30 seconds of simulation time. Both paths wait until the entire rig leaves the frame. Released loads share meshes across a pool capped at 24 passes, recycling the oldest at capacity. Opening and collapse use authored cloth poses. The [cockpit cargo page](../src/avionics/transport-displays.ts) reads the same door travel and release times. These are gameplay approximations of a relief flight. The [action camera](../src/camera/airdrop-camera.ts) runs after the normal rig on autopilot. Selecting a view releases it without interrupting the action.

The [An-225 action](../src/aircraft/models/an225/launch.ts) keeps the pilot in the carrier. Its [cycle](../src/gameplay/launch.ts) separates the end of tracking from the lifetime of the orbiter and wake. While on autopilot the carrier briefly climbs without changing the selected altitude. The mounted and detached models share geometry. Both draw from a single pair of exhaust volumes aligned to the active nozzles, including during ignition on the carrier. A [release frame](../src/aircraft/models/an225/trajectory.ts) provides the initial attitude, velocity and the origin for both the orbiter and the trail. The wake fades after 23 seconds. The orbiter continues its climb until it reaches 100 km or the pilot restores the payload. Restoration preserves the flight. Resetting the flight, changing aircraft or teleporting clears the sequence. [Tests](../tests/an225-action.test.ts) step the model through separation, pause, origin shifts and restoration.

The current solver models fixed-wing cruise. A [timed course](../src/gameplay/timed-course.ts) exercises the activity interface through the stage API, outside the flight menu. Ground contact, independent jumpers and other propulsion models would need their own simulation and presentation.

[Flight codes](sharing.md) identify a starting view. Local [preferences, photographs and cached tiles](../src/platform/storage) have separate lifetimes. A missing map tile can be downloaded again. A pilot’s photograph cannot.
