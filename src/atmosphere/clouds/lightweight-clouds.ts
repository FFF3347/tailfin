import * as THREE from 'three/webgpu';
import {
  Fn,
  cameraPosition,
  clamp,
  dot,
  float,
  instanceIndex,
  mix,
  normalize,
  normalWorld,
  positionLocal,
  positionWorld,
  pow,
  sin,
  smoothstep,
  uniform,
  vec3,
  vec4,
} from 'three/tsl';
import type { WeatherStyle } from '@/contracts';

/**
 * Direct-render cloud layer, all platforms.
 *
 * The volumetric composite only exists inside the post pipeline, which stays
 * off after silent black-screen failures, so this layer is what the pilot
 * actually sees. First version was one faceted ellipsoid per cloud in flat
 * MeshBasicMaterial: hard pixelated silhouettes ("16-bit clouds"). Now each
 * cumulus is a cluster of overlapping puffs (same instance budget: 160 PC,
 * 64 iPhone) shaded by a soft procedural node material: fresnel edge fade,
 * value-noise erosion, wrap sun lighting, bright tops over grey-blue bases.
 * No render target, no raymarch, no texture, no external asset.
 */
export const LIGHTWEIGHT_CLOUD_COUNT = 64;
const FIELD_RADIUS_M = 38_000;
const GRID_SNAP_M = 4_000;

function seeded(index: number, salt: number): number {
  const value = Math.sin(index * 127.1 + salt * 311.7) * 43_758.5453;
  return value - Math.floor(value);
}

export interface LightweightClouds {
  readonly group: THREE.Group;
  update(input: {
    readonly cameraPos: THREE.Vector3;
    readonly active: boolean;
    readonly coverage: number;
    readonly style: WeatherStyle;
    readonly elapsed: number;
    readonly sunElevation: number;
    readonly sunAzimuth?: number;
  }): void;
  dispose(): void;
}

export function createLightweightClouds(count = LIGHTWEIGHT_CLOUD_COUNT): LightweightClouds {
  const group = new THREE.Group();
  group.name = 'LightweightClouds';
  const desktop = count > LIGHTWEIGHT_CLOUD_COUNT;
  // Smooth silhouette geometry; still one instanced draw.
  const geometry = new THREE.SphereGeometry(1, desktop ? 28 : 20, desktop ? 18 : 14);

  const uColor = uniform(new THREE.Color(0xffffff));
  const uOpacity = uniform(0.5);
  const uSunDir = uniform(new THREE.Vector3(0.4, 0.8, 0.2));
  const uTime = uniform(0);

  const material = new THREE.MeshBasicNodeMaterial({
    transparent: true,
    depthWrite: false,
    fog: false,
  });
  material.colorNode = Fn(() => {
    const normal = normalize(normalWorld);
    const view = normalize(cameraPosition.sub(positionWorld));
    const ndv = clamp(dot(normal, view), 0, 1);
    // Soft volumetric-looking edge: centre dense, rim dissolves.
    const rim = pow(ndv, 1.35);
    // Procedural value-noise erosion so no two puffs share a silhouette.
    const seed = instanceIndex.toFloat().mul(17.31);
    const p = positionLocal.mul(2.6).add(vec3(seed, seed.mul(0.37), seed.mul(0.73)));
    const drift = uTime.mul(0.008);
    const n1 = sin(p.x.mul(2.1).add(drift)).mul(sin(p.y.mul(2.7))).mul(sin(p.z.mul(1.9).sub(drift)));
    const n2 = sin(p.x.mul(4.7).sub(drift.mul(1.7)))
      .mul(sin(p.y.mul(5.3).add(1.7)))
      .mul(sin(p.z.mul(4.1)));
    const n3 = sin(p.x.mul(9.1).add(3.1)).mul(sin(p.z.mul(8.3).sub(1.3)));
    const noise = n1.mul(0.55).add(n2.mul(0.3)).add(n3.mul(0.15)); // -1..1
    const density = clamp(rim.mul(1.25).add(noise.mul(0.38)).sub(0.18), 0, 1);
    const alpha = smoothstep(0.02, 0.85, density).mul(uOpacity);
    // Wrap sun lighting + vertical gradient: lit tops, shaded bases.
    const sun = clamp(dot(normal, normalize(uSunDir)).mul(0.5).add(0.5), 0, 1);
    const top = clamp(normal.y.mul(0.5).add(0.5), 0, 1);
    const shade = float(0.52).add(sun.mul(0.38)).add(top.mul(0.22));
    const base = uColor.mul(shade);
    const tinted = mix(base.mul(vec3(0.82, 0.88, 1.02)), base, top);
    return vec4(tinted, alpha);
  })();

  const mesh = new THREE.InstancedMesh(geometry, material, count);
  mesh.name = 'LightweightCloudPuffs';
  mesh.frustumCulled = false;
  mesh.renderOrder = 4;
  group.add(mesh);

  const matrix = new THREE.Matrix4();
  const position = new THREE.Vector3();
  const quaternion = new THREE.Quaternion();
  const euler = new THREE.Euler();
  const scale = new THREE.Vector3();

  // Cluster puffs into cumulus: desktop 4 lobes/cloud, iPhone 2 lobes/cloud,
  // same total instance budget as before.
  const lobes = desktop ? 4 : 2;
  const seeds = Array.from({ length: count }, (_, index) => {
    const cloud = Math.floor(index / lobes);
    const lobe = index % lobes;
    const angle = seeded(cloud, 1) * Math.PI * 2;
    const radius = 2_500 + Math.sqrt(seeded(cloud, 2)) * FIELD_RADIUS_M;
    const cloudWidth = 1_600 + seeded(cloud, 4) * 3_400;
    const main = lobe === 0;
    return {
      x: Math.cos(angle) * radius + (main ? 0 : (seeded(index, 11) - 0.5) * cloudWidth * 0.9),
      z: Math.sin(angle) * radius + (main ? 0 : (seeded(index, 12) - 0.5) * cloudWidth * 0.55),
      lift: seeded(cloud, 3) + (main ? 0.12 : seeded(index, 13) * 0.1),
      width: cloudWidth * (main ? 0.62 : 0.34 + seeded(index, 14) * 0.22),
      depth: cloudWidth * (main ? 0.45 : 0.26 + seeded(index, 15) * 0.16),
      height: (main ? 260 : 170) + seeded(index, 6) * 320,
      rank: seeded(cloud, 7),
      rotY: seeded(index, 16) * Math.PI,
    };
  });

  let laidOutFor = '';
  const layout = (style: WeatherStyle, coverage: number) => {
    const key = `${Math.round(style.cloudBase)}:${Math.round(style.cloudTop)}:${coverage.toFixed(2)}`;
    if (key === laidOutFor) return;
    laidOutFor = key;
    const visible = Math.max(0, Math.min(1, coverage));
    seeds.forEach((seed, index) => {
      const shown = seed.rank <= visible;
      const y =
        style.cloudBase + seed.lift * Math.min(1_800, (style.cloudTop - style.cloudBase) * 0.35);
      position.set(seed.x, y, seed.z);
      euler.set(0, seed.rotY, 0);
      quaternion.setFromEuler(euler);
      scale.set(
        shown ? seed.width : 0.001,
        shown ? seed.height : 0.001,
        shown ? seed.depth : 0.001,
      );
      matrix.compose(position, quaternion, scale);
      mesh.setMatrixAt(index, matrix);
    });
    mesh.instanceMatrix.needsUpdate = true;
  };

  return {
    group,
    update({ cameraPos, active, coverage, style, elapsed, sunElevation, sunAzimuth = 140 }) {
      group.visible = active && coverage > 0.01;
      if (!group.visible) return;
      layout(style, coverage);
      const driftX = (elapsed * style.windSpeedX * 0.35) % GRID_SNAP_M;
      const driftZ = (elapsed * style.windSpeedZ * 0.35) % GRID_SNAP_M;
      group.position.set(
        Math.round(cameraPos.x / GRID_SNAP_M) * GRID_SNAP_M + driftX,
        0,
        Math.round(cameraPos.z / GRID_SNAP_M) * GRID_SNAP_M + driftZ,
      );
      const daylight = THREE.MathUtils.clamp((sunElevation + 4) / 18, 0.12, 1);
      const grey = 1 - style.overcastMix * 0.45 - style.stormDarkening * 0.35;
      const warm = THREE.MathUtils.clamp(1 - Math.abs(sunElevation - 8) / 22, 0, 1) * 0.16;
      uColor.value.setRGB(
        Math.min(1, daylight * grey + warm),
        daylight * grey * 0.985,
        daylight * grey * (0.96 - warm * 0.4),
      );
      uOpacity.value = 0.5 + coverage * 0.42;
      uTime.value = elapsed;
      const el = THREE.MathUtils.clamp(sunElevation, -12, 75) * THREE.MathUtils.DEG2RAD;
      const az = sunAzimuth * THREE.MathUtils.DEG2RAD;
      uSunDir.value
        .set(Math.cos(el) * Math.sin(az), Math.sin(el), -Math.cos(el) * Math.cos(az))
        .normalize();
    },
    dispose() {
      geometry.dispose();
      material.dispose();
      mesh.dispose();
    },
  };
}
