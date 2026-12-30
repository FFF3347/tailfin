/**
 * Foreground traversal veil for the Cloud Lab live sky.
 *
 * Why this exists: the vendored Cloud Lab engine
 * (public/cloud-lab-test/engine/, MIT © 2026 Lovis Odin) renders an
 * opaque sky (alpha:false context, finish pass writes alpha 1; the
 * true per-pixel transmittance exists only in its internal history
 * texture and is discarded). Composited behind the alpha WebGPU
 * flight canvas, that gives a perfect sky but zero depth: aircraft
 * and terrain are always in front of every cloud, the horizon cuts
 * hard against the terrain, and no cloud ever passes in front during
 * a traversal.
 *
 * This veil is the depth approximation that fixes the composition
 * without modifying the vendored engine: a second, small WebGL2
 * canvas *in front of* the flight canvas (z-index 2, below every HUD
 * layer at 13+) that samples the Cloud Lab canvas as a texture and
 * re-presents only its cloud cores with derived alpha:
 * - Alpha from luminance + a hard saturation gate (only bright,
 *   near-neutral pixels are cloud; pale blue and golden sky are
 *   gated to ~nothing, squared falloff from saturation 0.04 to
 *   0.18). Honest limits: this is not transmittance. Dark storm
 *   cores and strongly golden-lit cores veil weakly through the
 *   sampled image and rely on the procedural wisps below; a
 *   near-white horizon sky is indistinguishable from cloud and can
 *   veil during a passage, which reads as horizon haze.
 * - Strength from cloudLabTraversalStrength (formation proximity /
 *   deck altitude + passage episodes), through an episode gate:
 *   below strength 0.08 alpha is exactly 0, so between passages
 *   nothing sits in front of the aircraft and terrain. During a
 *   passage alpha is capped at 0.55 globally and attenuated around
 *   screen centre (floor 0.22, so centre alpha ≤ ~0.15), so the
 *   aircraft stays readable and there is never a whiteout.
 * - Below-horizon attenuation (terrain is nearer than the formation
 *   except mid-traversal) plus a soft haze band on the geometric
 *   horizon line, pitched/rolled with the camera, capped at 0.12,
 *   episode-gated like the rest and inside the centre keep-clear,
 *   so the terrain edge melts into the cloud sky during a passage
 *   instead of cutting against it.
 * - Procedural wisps scrolling with flown distance, tinted by the
 *   sampled cloud colour, sell the actual passing-through motion
 *   even where the background image is smooth.
 *
 * Cost: one canvas-to-texture upload of the (already pixel-budgeted)
 * cloud canvas plus a fullscreen pass at 0.62× its resolution per
 * presented frame. If WebGL2 is unavailable or the veil context is
 * lost, it disables itself and the background sky keeps working.
 */

export interface CloudLabVeilFrame {
  /** Traversal strength 0..~0.92 (cloudLabTraversalStrength, smoothed). */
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
export const CLOUD_LAB_VEIL_BAND_CAP = 0.12;
/** Keep-clear floor at screen centre: centre alpha ≤ (0.55+0.12)·0.22. */
export const CLOUD_LAB_VEIL_CENTRE_FLOOR = 0.22;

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
  // Soft 5-tap sample: the veil is vapour, never a sharp copy.
  vec2 tap = 1.6 / uResolution;
  vec3 color = texture(uCloud, uv).rgb * 0.36
    + texture(uCloud, uv + vec2(tap.x, 0.)).rgb * 0.16
    + texture(uCloud, uv - vec2(tap.x, 0.)).rgb * 0.16
    + texture(uCloud, uv + vec2(0., tap.y)).rgb * 0.16
    + texture(uCloud, uv - vec2(0., tap.y)).rgb * 0.16;

  // Cloud cores are bright and near-neutral; pale blue sky and
  // golden sky/horizon are saturated and must contribute ~nothing,
  // hence the hard, squared saturation gate (0.04 -> 0.18). This
  // stands in for the transmittance the opaque engine discards.
  float lum = dot(color, vec3(0.2126, 0.7152, 0.0722));
  float sat = max(color.r, max(color.g, color.b)) - min(color.r, min(color.g, color.b));
  float satGate = 1. - smoothstep(0.04, 0.18, sat);
  float cloudiness = smoothstep(0.66, 0.95, lum) * satGate * satGate;

  // Signed distance to the pitched/rolled horizon line (uv units).
  float horizonDist = uv.y - (uHorizonY + (uv.x - 0.5) * uRollTan * aspect);
  // GLSL smoothstep is undefined for edge0 >= edge1: the falling
  // edge is written 1 - smoothstep(low, high, x), never inverted.
  float below = 1. - smoothstep(-0.20, 0.03, horizonDist);
  // Terrain is nearer than the formation: below the horizon the veil
  // only closes over it mid-traversal.
  float depthFactor = mix(1., mix(0.20, 0.78, uStrength), below);

  // Wisps streaming past with flown distance.
  vec2 wispUv = vec2(uv.x * aspect * 2.6, uv.y * 4.2);
  float n1 = noise(wispUv + vec2(uFlow * 0.55, uFlow * 1.35));
  float n2 = noise(wispUv * 2.3 - vec2(uFlow * 0.8, uFlow * 1.9));
  float wisp = smoothstep(0.52, 0.86, n1) * (0.45 + 0.55 * smoothstep(0.45, 0.80, n2));

  // Episode gate: outside a passage (strength <= 0.08, which covers
  // the whole ambient proximity term) alpha is exactly 0 — no ghost
  // of the sky in front of aircraft/terrain between episodes.
  float gate = smoothstep(0.08, 0.42, uStrength);
  float alphaCloud = cloudiness * gate * 0.58 * depthFactor;
  float alphaWisp = wisp * gate * 0.28 * depthFactor;
  float core = min(alphaCloud + alphaWisp, 0.55);

  // Keep the aircraft (screen centre in chase/cockpit framing)
  // readable: the veil thins there but still crosses wings and edges.
  float centre = length((uv - vec2(0.5, 0.47)) / vec2(0.30, 0.24));
  float keepClear = mix(0.22, 1., smoothstep(0.55, 1.15, centre));

  // Horizon haze band: melts the terrain/sky cut while traversing.
  // Capped at 0.12, episode-gated, and inside keepClear below, so it
  // can never wash over the aircraft at screen centre.
  float band = min(
    exp(-pow(horizonDist / 0.05, 2.)) * 0.12 * gate * (0.35 + 0.65 * cloudiness),
    0.12
  );

  float alpha = clamp((core + band) * keepClear, 0., 0.55);
  vec3 veilColor = mix(color, vec3(1., 0.97, 0.92), wisp * 0.35 * uStrength);
  veilColor = mix(veilColor, vec3(1.), 0.08 * uStrength);
  // Premultiplied output for the alpha canvas compositor.
  frag = vec4(veilColor * alpha, alpha);
}`;

/** Veil resolution relative to the cloud canvas; vapour needs no more. */
const VEIL_SCALE = 0.62;

export interface CloudLabVeilAlphaInput {
  /** Sampled Cloud Lab colour, rgb 0..1 (after the shader's 5-tap blur). */
  readonly color: readonly [number, number, number];
  /** Traversal strength, as handed to the shader (uStrength). */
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
 * for coefficient, so the veil's guarantees (zero alpha outside an
 * episode, hard saturation gate, band ≤0.12 inside the keep-clear,
 * global cap 0.55, protected centre) are unit-testable numerically
 * instead of by reading shader text. The wiring test pins the shader
 * literals to the exported caps above; keep both in sync.
 */
export function cloudLabVeilAlpha(input: CloudLabVeilAlphaInput): number {
  const [r, g, b] = input.color;
  const strength = clamp01(input.strength);
  const lum = 0.2126 * r + 0.7152 * g + 0.0722 * b;
  const sat = Math.max(r, g, b) - Math.min(r, g, b);
  const satGate = 1 - smoothstep01(0.04, 0.18, sat);
  const cloudiness = smoothstep01(0.66, 0.95, lum) * satGate * satGate;
  const below = 1 - smoothstep01(-0.2, 0.03, input.horizonDist);
  const depthFactor = mix(1, mix(0.2, 0.78, strength), below);
  const gate = smoothstep01(0.08, 0.42, strength);
  const alphaCloud = cloudiness * gate * 0.58 * depthFactor;
  const alphaWisp = clamp01(input.wisp) * gate * 0.28 * depthFactor;
  const core = Math.min(alphaCloud + alphaWisp, CLOUD_LAB_VEIL_ALPHA_CAP);
  const keepClear = mix(CLOUD_LAB_VEIL_CENTRE_FLOOR, 1, smoothstep01(0.55, 1.15, input.centre));
  const band = Math.min(
    Math.exp(-((input.horizonDist / 0.05) ** 2)) *
      CLOUD_LAB_VEIL_BAND_CAP *
      gate *
      (0.35 + 0.65 * cloudiness),
    CLOUD_LAB_VEIL_BAND_CAP,
  );
  return Math.min(CLOUD_LAB_VEIL_ALPHA_CAP, Math.max(0, (core + band) * keepClear));
}

export function createCloudLabVeil(container: HTMLElement): CloudLabVeil {
  const canvas = document.createElement('canvas');
  canvas.setAttribute('aria-label', 'Voile de traversée de nuages Cloud Lab');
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
