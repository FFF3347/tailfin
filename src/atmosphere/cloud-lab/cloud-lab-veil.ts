/**
 * Permanent foreground cloud layer for the Cloud Lab live sky
 * (« nuages devant terrain »).
 *
 * Why this exists: the vendored Cloud Lab engine
 * (public/cloud-lab-test/engine/, MIT © 2026 Lovis Odin) renders an
 * opaque sky (alpha:false context, finish pass writes alpha 1; the
 * true per-pixel transmittance exists only in its internal history
 * texture and is discarded). Composited behind the alpha WebGPU
 * flight canvas, that gives a perfect sky but the wrong depth order:
 * terrain always masks every cloud, so however low the background
 * formation is framed, the clouds still read as beyond the horizon
 * line and never cross in front of the hills. Lowering the horizon
 * cannot fix a compositing order.
 *
 * The fix is therefore a second, small WebGL2 canvas *in front of*
 * the flight canvas (z-index 2, below every HUD layer at 13+) that
 * samples the Cloud Lab canvas as a texture and re-presents its
 * cloud mass in front of aircraft and terrain, permanently — not
 * only during passage episodes:
 * - Strength (cloudLabTraversalStrength) has a high per-family floor
 *   plus proximity/episode bonuses, and the shader presence factor
 *   itself floors at 0.50, so no gate can switch the layer off
 *   between episodes. Episodes only thicken it.
 * - Alpha derives from luminance + warmth (red-minus-blue), with a
 *   blue-excess penalty that keeps saturated blue sky weak. There is
 *   deliberately no saturation gate: the previous hard gate rejected
 *   exactly the golden-lit cumulus cores this sky is built around.
 *   Honest limits: this is not transmittance. Dark storm cores veil
 *   weakly through the sampled image and rely on the wisps/band; a
 *   near-white horizon sky is indistinguishable from cloud and veils
 *   as horizon haze; pale blue-grey reads as cloud shadow/haze.
 * - Sampling is zoomed (0.78x / 0.62y around screen centre/horizon)
 *   and shifted up (+0.18 uv) before the soft 5-tap blur, blended
 *   70/30 with the unshifted sample: cloud mass that the background
 *   places above the horizon is pulled down across the horizon line
 *   and over the low terrain, instead of stopping at the skyline.
 * - The envelope is strongest at and below the horizon (the terrain
 *   zone) and weaker high in the sky, with a horizon haze band
 *   capped at 0.18 inside the centre keep-clear.
 * - Anti-whiteout: global alpha cap 0.55, centre keep-clear floor
 *   0.18 (centre alpha <= ~0.13 even maxed), so the aircraft stays
 *   readable while wings and frame edges are genuinely veiled.
 * - Procedural wisps scrolling with flown distance, gated by the
 *   same cloudiness so clear blue sky stays clear, sell the
 *   passing-through motion where the background image is smooth.
 *
 * Cost: one canvas-to-texture upload of the (already pixel-budgeted)
 * cloud canvas plus a fullscreen pass at 0.62x its resolution per
 * presented frame. If WebGL2 is unavailable or the veil context is
 * lost, it disables itself and the background sky keeps working.
 */

export interface CloudLabVeilFrame {
  /** Foreground strength: high per-family floor + bonuses, 0..0.92 (smoothed). */
  readonly strength: number;
  /** Horizon height in UV y, 0 = bottom (cloudLabHorizonUvY). */
  readonly horizonUvY: number;
  /** Cloud Lab roll, radians (right bank negative). */
  readonly rollRad: number;
  /** Total horizontal distance flown, km; drives wisp scroll. */
  readonly flowKm: number;
}

export interface CloudLabVeil {
  /** False when WebGL2 was unavailable or the context was lost. */
  readonly available: boolean;
  draw(source: HTMLCanvasElement, frame: CloudLabVeilFrame): void;
  setVisible(visible: boolean): void;
  dispose(): void;
}

/** Global veil alpha ceiling (shader clamp; tests pin the literal). */
export const CLOUD_LAB_VEIL_ALPHA_CAP = 0.55;
/** Horizon haze band alpha ceiling, before the centre keep-clear. */
export const CLOUD_LAB_VEIL_BAND_CAP = 0.18;
/** Keep-clear floor at screen centre: centre alpha ≤ (0.55+0.18)·0.18 ≈ 0.13. */
export const CLOUD_LAB_VEIL_CENTRE_FLOOR = 0.18;
/** Shader presence floor: the foreground layer never gates to zero. */
export const CLOUD_LAB_VEIL_PRESENCE_FLOOR = 0.5;
/** Foreground sampling zoom around screen centre (x) — magnifies the mass. */
export const CLOUD_LAB_VEIL_SAMPLE_SCALE_X = 0.78;
/** Foreground sampling zoom around the horizon (y) — stretches mass downward. */
export const CLOUD_LAB_VEIL_SAMPLE_SCALE_Y = 0.62;
/** Upward sample shift (uv): above-horizon cloud is pulled over low terrain. */
export const CLOUD_LAB_VEIL_SAMPLE_SHIFT_Y = 0.18;

/**
 * CPU mirror of the shader's foreground sample coordinates: where a
 * fragment at `uv` reads the background cloud image from. Below the
 * horizon the sample sits far above the fragment (at/above the
 * horizon line for the upper terrain band), which is what drags the
 * cloud mass across the skyline and in front of the hills.
 */
export function cloudLabForegroundSampleUv(
  uv: readonly [number, number],
  horizonUvY: number,
): readonly [number, number] {
  const clampUv = (value: number): number => Math.min(0.98, Math.max(0.02, value));
  return [
    clampUv(0.5 + (uv[0] - 0.5) * CLOUD_LAB_VEIL_SAMPLE_SCALE_X),
    clampUv(
      horizonUvY +
        (uv[1] - horizonUvY) * CLOUD_LAB_VEIL_SAMPLE_SCALE_Y +
        CLOUD_LAB_VEIL_SAMPLE_SHIFT_Y,
    ),
  ];
}

const VERTEX = `#version 300 es
void main() {
  gl_Position = vec4(gl_VertexID == 1 ? 3. : -1., gl_VertexID == 2 ? 3. : -1., 0., 1.);
}`;

const FRAGMENT = `#version 300 es
precision highp float;
uniform sampler2D uCloud;
uniform vec2 uResolution;
uniform float uStrength;
uniform float uHorizonY;
uniform float uRollTan;
uniform float uFlow;
out vec4 frag;

float hash(vec2 p) {
  return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
}
float noise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3. - 2. * f);
  return mix(
    mix(hash(i), hash(i + vec2(1., 0.)), u.x),
    mix(hash(i + vec2(0., 1.)), hash(i + vec2(1., 1.)), u.x),
    u.y
  );
}

void main() {
  vec2 uv = gl_FragCoord.xy / uResolution;
  float aspect = uResolution.x / uResolution.y;
  // Signed distance to the pitched/rolled horizon line (uv units).
  float horizonDist = uv.y - (uHorizonY + (uv.x - 0.5) * uRollTan * aspect);
  // Foreground sampling: zoomed around centre/horizon and shifted up,
  // so cloud mass the background keeps above the skyline is pulled
  // down across the horizon and over the low terrain. Blended with
  // the unshifted sample so the layer stays registered to the sky.
  vec2 sampleUv = clamp(
    vec2(
      0.5 + (uv.x - 0.5) * 0.78,
      uHorizonY + (uv.y - uHorizonY) * 0.62 + 0.18
    ),
    vec2(0.02),
    vec2(0.98)
  );
  // Soft 5-tap sample: the veil is vapour, never a sharp copy.
  vec2 tap = 1.6 / uResolution;
  vec3 shifted = texture(uCloud, sampleUv).rgb * 0.36
    + texture(uCloud, sampleUv + vec2(tap.x, 0.)).rgb * 0.16
    + texture(uCloud, sampleUv - vec2(tap.x, 0.)).rgb * 0.16
    + texture(uCloud, sampleUv + vec2(0., tap.y)).rgb * 0.16
    + texture(uCloud, sampleUv - vec2(0., tap.y)).rgb * 0.16;
  vec3 color = shifted * 0.70 + texture(uCloud, uv).rgb * 0.30;

  // Alpha from luminance + warmth, NOT saturation: golden-lit cores
  // are saturated by construction and must veil in front of the
  // terrain. Saturated blue sky is suppressed by its blue excess
  // (blue above both red and green), which cloud cores do not have.
  float lum = dot(color, vec3(0.2126, 0.7152, 0.0722));
  float warmth = clamp((color.r - color.b + 0.08) / 0.55, 0., 1.);
  float blueExcess = color.b - max(color.r, color.g);
  float notBlueSky = 1. - 0.90 * smoothstep(0.015, 0.13, blueExcess);
  float cloudiness = clamp(
    smoothstep(0.36, 0.90, lum) * notBlueSky * (0.72 + 0.38 * warmth),
    0.,
    1.
  );

  // Envelope: strongest at and below the horizon (terrain zone),
  // weaker high in the sky. GLSL smoothstep is undefined for
  // edge0 >= edge1: falling edges are 1 - smoothstep(low, high, x).
  float below = 1. - smoothstep(-0.28, 0.06, horizonDist);
  float envelope = clamp(
    0.62 + 0.38 * below + 0.30 * exp(-pow(horizonDist / 0.16, 2.)),
    0.62,
    1.18
  );

  // Wisps streaming past with flown distance, gated by cloudiness so
  // clear blue sky does not sprout foreground vapour.
  vec2 wispUv = vec2(uv.x * aspect * 2.6, uv.y * 4.2);
  float n1 = noise(wispUv + vec2(uFlow * 0.55, uFlow * 1.35));
  float n2 = noise(wispUv * 2.3 - vec2(uFlow * 0.8, uFlow * 1.9));
  float wisp = smoothstep(0.52, 0.86, n1) * (0.45 + 0.55 * smoothstep(0.45, 0.80, n2));

  // Permanent presence: floor 0.50, rising to 1 with strength. There
  // is no episode gate — episodes thicken a layer that is always in
  // front of the terrain, they do not switch it on.
  float presence = mix(0.50, 1., smoothstep(0.20, 0.85, uStrength));
  float alphaCloud = cloudiness * presence * 0.62 * envelope;
  float alphaWisp = wisp * presence * 0.26 * envelope * (0.25 + 0.75 * cloudiness);
  float core = min(alphaCloud + alphaWisp, 0.55);

  // Keep the aircraft (screen centre in chase/cockpit framing)
  // readable: the veil thins there but still crosses wings and edges.
  float centre = length((uv - vec2(0.5, 0.47)) / vec2(0.30, 0.24));
  float keepClear = mix(0.18, 1., smoothstep(0.55, 1.15, centre));

  // Horizon haze band: melts the terrain/sky cut permanently.
  // Capped at 0.18 and inside keepClear below, so it can never wash
  // over the aircraft at screen centre.
  float band = min(
    exp(-pow(horizonDist / 0.07, 2.)) * 0.18 * presence * (0.25 + 0.75 * cloudiness),
    0.18
  );

  float alpha = clamp((core + band) * keepClear, 0., 0.55);
  vec3 veilColor = mix(color, vec3(1., 0.97, 0.92), wisp * 0.35 * presence);
  veilColor = mix(veilColor, vec3(1.), 0.08 * presence);
  // Premultiplied output for the alpha canvas compositor.
  frag = vec4(veilColor * alpha, alpha);
}`;

/** Veil resolution relative to the cloud canvas; vapour needs no more. */
const VEIL_SCALE = 0.62;

export interface CloudLabVeilAlphaInput {
  /** Sampled Cloud Lab colour, rgb 0..1 (after the shader's 5-tap blur). */
  readonly color: readonly [number, number, number];
  /** Foreground strength, as handed to the shader (uStrength). */
  readonly strength: number;
  /** Signed distance to the horizon line, uv units (shader horizonDist). */
  readonly horizonDist: number;
  /** Normalised distance from screen centre (shader centre; 0 = centre). */
  readonly centre: number;
  /** Procedural wisp value 0..1 (shader wisp). */
  readonly wisp: number;
}

const clamp01 = (value: number): number => Math.min(1, Math.max(0, value));
const smoothstep01 = (edge0: number, edge1: number, value: number): number => {
  const t = clamp01((value - edge0) / (edge1 - edge0));
  return t * t * (3 - 2 * t);
};
const mix = (a: number, b: number, t: number): number => a + (b - a) * t;

/**
 * CPU mirror of the fragment shader's alpha computation, coefficient
 * for coefficient, so the foreground layer's guarantees (permanent
 * presence with no episode gate, golden cores veiling below the
 * horizon, blue sky weak, horizon/low envelope, band ≤0.18 inside
 * the keep-clear, global cap 0.55, protected centre) are unit-testable
 * numerically instead of by reading shader text. The wiring test pins
 * the shader literals to the exported caps above; keep both in sync.
 */
export function cloudLabVeilAlpha(input: CloudLabVeilAlphaInput): number {
  const [r, g, b] = input.color;
  const strength = clamp01(input.strength);
  const lum = 0.2126 * r + 0.7152 * g + 0.0722 * b;
  const warmth = clamp01((r - b + 0.08) / 0.55);
  const blueExcess = b - Math.max(r, g);
  const notBlueSky = 1 - 0.9 * smoothstep01(0.015, 0.13, blueExcess);
  const cloudiness = clamp01(smoothstep01(0.36, 0.9, lum) * notBlueSky * (0.72 + 0.38 * warmth));
  const below = 1 - smoothstep01(-0.28, 0.06, input.horizonDist);
  const envelope = Math.min(
    1.18,
    Math.max(0.62, 0.62 + 0.38 * below + 0.3 * Math.exp(-((input.horizonDist / 0.16) ** 2))),
  );
  const presence = mix(CLOUD_LAB_VEIL_PRESENCE_FLOOR, 1, smoothstep01(0.2, 0.85, strength));
  const alphaCloud = cloudiness * presence * 0.62 * envelope;
  const alphaWisp = clamp01(input.wisp) * presence * 0.26 * envelope * (0.25 + 0.75 * cloudiness);
  const core = Math.min(alphaCloud + alphaWisp, CLOUD_LAB_VEIL_ALPHA_CAP);
  const keepClear = mix(CLOUD_LAB_VEIL_CENTRE_FLOOR, 1, smoothstep01(0.55, 1.15, input.centre));
  const band = Math.min(
    Math.exp(-((input.horizonDist / 0.07) ** 2)) *
      CLOUD_LAB_VEIL_BAND_CAP *
      presence *
      (0.25 + 0.75 * cloudiness),
    CLOUD_LAB_VEIL_BAND_CAP,
  );
  return Math.min(CLOUD_LAB_VEIL_ALPHA_CAP, Math.max(0, (core + band) * keepClear));
}

export function createCloudLabVeil(container: HTMLElement): CloudLabVeil {
  const canvas = document.createElement('canvas');
  canvas.setAttribute('aria-label', 'Nuages Cloud Lab devant le terrain');
  // Above the flight canvas (z-index 1), below every HUD layer (13+).
  canvas.style.cssText =
    'position:absolute;inset:0;width:100%;height:100%;display:none;z-index:2;pointer-events:none;';
  container.appendChild(canvas);

  let gl: WebGL2RenderingContext | null = null;
  let program: WebGLProgram | null = null;
  let texture: WebGLTexture | null = null;
  let uniforms: Record<string, WebGLUniformLocation | null> = {};
  let available = false;
  let visible = false;
  let disposed = false;

  canvas.addEventListener('webglcontextlost', (event) => {
    event.preventDefault();
    // The veil is an enhancement: losing it must not kill the sky.
    available = false;
    canvas.style.display = 'none';
    console.warn('[Tailfin] Cloud Lab veil context lost; background sky continues.');
  });

  try {
    gl = canvas.getContext('webgl2', {
      alpha: true,
      premultipliedAlpha: true,
      depth: false,
      stencil: false,
      antialias: false,
      preserveDrawingBuffer: false,
    });
    if (!gl) throw new Error('WebGL2 indisponible pour le voile');
    const compile = (type: number, source: string): WebGLShader => {
      const shader = gl!.createShader(type);
      if (!shader) throw new Error('shader voile non créé');
      gl!.shaderSource(shader, source);
      gl!.compileShader(shader);
      if (!gl!.getShaderParameter(shader, gl!.COMPILE_STATUS)) {
        throw new Error('shader voile: ' + gl!.getShaderInfoLog(shader));
      }
      return shader;
    };
    program = gl.createProgram();
    if (!program) throw new Error('programme voile non créé');
    gl.attachShader(program, compile(gl.VERTEX_SHADER, VERTEX));
    gl.attachShader(program, compile(gl.FRAGMENT_SHADER, FRAGMENT));
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
      throw new Error('lien voile: ' + gl.getProgramInfoLog(program));
    }
    uniforms = {};
    for (const name of ['uCloud', 'uResolution', 'uStrength', 'uHorizonY', 'uRollTan', 'uFlow']) {
      uniforms[name] = gl.getUniformLocation(program, name);
    }
    texture = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
    available = true;
  } catch (error) {
    console.warn('[Tailfin] Cloud Lab veil unavailable:', error);
    available = false;
  }

  return {
    get available() {
      return available;
    },
    draw(source, frame) {
      if (disposed || !available || !gl || !program || !visible) return;
      const width = Math.max(1, Math.round(source.width * VEIL_SCALE));
      const height = Math.max(1, Math.round(source.height * VEIL_SCALE));
      if (canvas.width !== width || canvas.height !== height) {
        canvas.width = width;
        canvas.height = height;
      }
      gl.viewport(0, 0, width, height);
      gl.useProgram(program);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, texture);
      // The engine canvas uses preserveDrawingBuffer, so this upload
      // is valid in the same task as its draw.
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, source);
      gl.uniform1i(uniforms['uCloud'] ?? null, 0);
      gl.uniform2f(uniforms['uResolution'] ?? null, width, height);
      gl.uniform1f(uniforms['uStrength'] ?? null, frame.strength);
      gl.uniform1f(uniforms['uHorizonY'] ?? null, frame.horizonUvY);
      // Right bank is a negative Cloud Lab roll and the horizon rises
      // to the right; clamp so steep banks keep a sane band.
      const rollTan = Math.max(-1.2, Math.min(1.2, Math.tan(-frame.rollRad)));
      gl.uniform1f(uniforms['uRollTan'] ?? null, rollTan);
      gl.uniform1f(uniforms['uFlow'] ?? null, frame.flowKm);
      gl.clearColor(0, 0, 0, 0);
      gl.clear(gl.COLOR_BUFFER_BIT);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    },
    setVisible(next) {
      visible = next;
      canvas.style.display = next && available ? 'block' : 'none';
    },
    dispose() {
      disposed = true;
      if (gl && texture) gl.deleteTexture(texture);
      if (gl && program) gl.deleteProgram(program);
      canvas.remove();
    },
  };
}
