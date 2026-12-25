# Browser support and troubleshooting

## Requirements

Tailfin uses Three.js WebGPU and requires a browser with WebGPU enabled and a working GPU driver. A current desktop Chrome or Edge installation with hardware acceleration enabled is the recommended baseline. The project is a sightseeing simulator, not a flight-training or navigation tool.

## iPhone and iPad

Support on iOS/iPadOS is experimental and is not currently considered reliable. A known startup failure can return the user to the flight menu on the first attempt and produce a Safari page error on a subsequent attempt. This has been observed even though the same device ran earlier Tailfin builds.

The Apple-mobile compatibility path skips the eager Three.js `renderer.compileAsync()` scene precompile, starts on the performance quality preset with a bounded pixel budget, disables the city-lighting pass at startup, does not allocate the post-processing/cloud-composite render targets while those passes are off, uses a 1024 shadow map, and recreates the engine at most once after a graphics-device loss. This reduces GPU memory pressure — the likely cause of Safari killing and reloading the tab — but does not guarantee that every device has enough GPU memory for the scene. The exact cause of any remaining iOS failure is under investigation.

### When reporting a failure

Include the iPhone/iPad model, iOS/iPadOS version, browser and browser version, whether the first attempt returns to the menu, and whether a second attempt crashes or reloads the browser. Note whether the failure occurs at approximately 90% progress. Avoid repeated retries after Safari reports a page error.

For diagnosis, distinguish a return to the in-app menu from a browser-level crash: the former may be a handled setup failure, while the latter can indicate GPU-process termination or resource exhaustion. Neither symptom alone proves a specific root cause.

## Desktop troubleshooting

- Enable hardware acceleration and WebGPU in a supported browser.
- Update the browser and GPU driver, then reload the page.
- Close other GPU-intensive tabs if renderer initialization or the first frame fails.
- If the page reports a graphics-device loss, capture the browser version, GPU model and console error when possible.
