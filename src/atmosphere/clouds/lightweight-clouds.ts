import * as THREE from 'three/webgpu';
import type { WeatherStyle } from '@/contracts';

/**
 * Direct-render cloud layer for Apple mobile.
 *
 * The volumetric cloud composite only exists inside the post-processing
 * pipeline, which is deliberately not allocated on iPhone (GPU memory kills
 * the Safari tab). Without this layer the direct scene renderer shows a
 * perfectly clear sky whatever the weather preset says. One instanced draw
 * of flattened soft ellipsoids restores visible cumulus at negligible cost:
 * no render target, no raymarch, no temporal history.
 */
export const LIGHTWEIGHT_CLOUD_COUNT = 150;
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
  }): void;
  dispose(): void;
}

export function createLightweightClouds(): LightweightClouds {
  const group = new THREE.Group();
  group.name = 'LightweightClouds';
  const geometry = new THREE.SphereGeometry(1, 10, 7);
  const material = new THREE.MeshBasicMaterial({
    color: 0xffffff,
    transparent: true,
    opacity: 0.5,
    depthWrite: false,
    fog: false,
  });
  const mesh = new THREE.InstancedMesh(geometry, material, LIGHTWEIGHT_CLOUD_COUNT);
  mesh.name = 'LightweightCloudPuffs';
  mesh.frustumCulled = false;
  mesh.renderOrder = 4;
  group.add(mesh);

  const matrix = new THREE.Matrix4();
  const position = new THREE.Vector3();
  const quaternion = new THREE.Quaternion();
  const scale = new THREE.Vector3();
  const seeds = Array.from({ length: LIGHTWEIGHT_CLOUD_COUNT }, (_, index) => {
    const angle = seeded(index, 1) * Math.PI * 2;
    const radius = 2_500 + Math.sqrt(seeded(index, 2)) * FIELD_RADIUS_M;
    return {
      x: Math.cos(angle) * radius,
      z: Math.sin(angle) * radius,
      lift: seeded(index, 3),
      width: 900 + seeded(index, 4) * 2_400,
      depth: 650 + seeded(index, 5) * 1_700,
      height: 130 + seeded(index, 6) * 280,
      rank: seeded(index, 7),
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
    update({ cameraPos, active, coverage, style, elapsed, sunElevation }) {
      group.visible = active && coverage > 0.01;
      if (!group.visible) return;
      layout(style, coverage);
      // Snap to a coarse grid so clouds keep parallax instead of following
      // the camera rigidly, and drift slowly with the weather wind.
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
      material.color.setRGB(
        Math.min(1, daylight * grey + warm),
        daylight * grey * 0.985,
        daylight * grey * (0.96 - warm * 0.4),
      );
      material.opacity = 0.34 + coverage * 0.34;
    },
    dispose() {
      geometry.dispose();
      material.dispose();
      mesh.dispose();
    },
  };
}
