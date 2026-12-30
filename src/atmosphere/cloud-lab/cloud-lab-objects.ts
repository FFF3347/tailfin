import * as THREE from 'three/webgpu';
import {
  Fn,
  cameraPosition,
  clamp,
  dot,
  float,
  attribute,
  length,
  mix,
  normalize,
  normalWorld,
  positionLocal,
  positionView,
  positionWorld,
  pow,
  sin,
  smoothstep,
  uniform,
  vec3,
  vec4,
} from 'three/tsl';
import {
  CLOUD_LAB_BACK_SHELL_ALPHA,
  CLOUD_LAB_DEPTH_SPECS,
  CLOUD_LAB_MAX_PUFFS,
  CLOUD_LAB_NEAR_FADE_END_M,
  CLOUD_LAB_NEAR_FADE_START_M,
  CLOUD_LAB_PALETTES,
  cloudLabBackShellFactor,
  cloudLabCentreFade,
  cloudLabCentreFadeEndM,
  cloudLabEllipsoidQ,
  cloudLabScreenScore,
  cloudLabVisibleFraction,
  generateCloudLabLayout,
  wrapCloudLabCoord,
  type CloudLabDepthSpec,
  type CloudLabPuff,
} from './cloud-lab-depth';
import type { CloudLabPreset, Vec3Like } from './cloud-lab-sync';

/**
 * Cloud Lab clouds as real 3D objects in the WebGPU scene
 * (« profondeur réelle »).
 *
 * One InstancedMesh of low-segment ellipsoid puffs (≤ 360 instances,
 * one draw call), depthTest on and depthWrite off: opaque terrain
 * and aircraft occlude clouds behind them, clouds in front blend
 * over them — the ordering the old behind-canvas sky + foreground
 * veil could never produce. Cluster anchors are wrapped modulo the
 * preset tile around the camera (world-anchored field, not
 * heading-following), altitude bands are real metres with puff
 * geometry clamped inside them, and coverage is the visible
 * cluster fraction.
 *
 * Shading is procedural TSL, no texture and no raymarch: fresnel
 * rim density, value-noise erosion per puff seed, warm lit tops
 * over grey-blue bases by world height in the band, wrap sun
 * lighting plus forward-scattering edge glow toward the sun.
 *
 * Fades: near fragments dissolve per-fragment (positionView), so
 * entering a puff is a soft passage rather than a whiteout or a
 * hard clip; the distance fade is per-instance on the puff centre
 * (CPU-computed alpha in the instanced attribute, uniform over the
 * puff, ending before the wrap seam for that puff's anchor offset)
 * so a re-entering cluster can never pop — a per-fragment distance
 * fade let huge offset puffs reappear at alpha ≈ 1.
 *
 * Traversal interior: a second InstancedMesh draws the BackSide
 * shell of near puffs only (ellipsoid q < 1.9, alpha ramped by q,
 * 0.4× front alpha), so inside a puff the far wall is a soft haze
 * instead of empty air, without paying DoubleSide fill on the
 * whole field. From above a deck no back shell is drawn (q ≫ 2
 * vertically). Honest limit: it is one ellipsoid shell, not a
 * volume — density inside still comes from overlapping puffs.
 *
 * Transparency sorting: instances are sorted back-to-front on the
 * CPU every presented frame (≤ 360 puffs, pooled records, no
 * per-frame allocation) and each puff's seed/shade/alpha travels
 * with it via an instanced attribute (not instanceColor, which
 * node materials multiply into the diffuse), so the sort never
 * reshuffles the noise pattern. Overlapping puffs of similar
 * colour composite in that order; there is no per-fragment depth
 * sorting inside a puff, which is the honest limit of instanced
 * alpha. Adaptive quality sheds by screen footprint (angular
 * size), not distance alone.
 *
 * Origin rebase: the terrain rebases world coordinates by ~30 km
 * steps; shiftOrigin() moves the drift by the same step so the
 * anchored field is invariant across the rebase instead of
 * teleporting (camera and puffs both translate by −shift).
 */

export interface CloudLabObjectsStats {
  /** Front-shell instances actually drawn this frame. */
  readonly drawn: number;
  /** Near-puff interior (BackSide) shells drawn this frame. */
  readonly backShells: number;
  /** Layout size for the active family. */
  readonly totalPuffs: number;
  readonly visibleClusters: number;
  readonly totalClusters: number;
  readonly spec: CloudLabDepthSpec;
}

export interface CloudLabObjects {
  readonly group: THREE.Group;
  update(input: {
    readonly cameraPos: Vec3Like;
    readonly preset: CloudLabPreset;
    readonly coverage: number;
    readonly sunElevationDeg: number;
    readonly sunAzimuthDeg: number;
    readonly elapsedSeconds: number;
    /** Adaptive instance fraction, 0..1 (largest screen puffs kept). */
    readonly qualityFraction: number;
  }): CloudLabObjectsStats;
  /**
   * Terrain origin rebase: world coordinates translate by
   * (−shiftX, −shiftZ). The drift follows so every puff matrix
   * translates by exactly the same step (field invariance).
   */
  shiftOrigin(shiftX: number, shiftZ: number): void;
  dispose(): void;
}

export function createCloudLabObjects(scene: THREE.Scene): CloudLabObjects {
  const group = new THREE.Group();
  group.name = 'CloudLabObjects';
  group.visible = false;

  const uTopColor = uniform(new THREE.Color(1.28, 0.94, 0.63));
  const uBaseColor = uniform(new THREE.Color(0.42, 0.47, 0.58));
  const uSunTint = uniform(new THREE.Color(1, 0.62, 0.32));
  const uSunDir = uniform(new THREE.Vector3(0.4, 0.8, 0.2));
  const uOpacity = uniform(0.85);
  const uErosion = uniform(0.42);
  const uBaseM = uniform(1_600);
  const uTopM = uniform(3_400);
  const uTime = uniform(0);

  // Per-puff (seed, shade variation, alpha scale), rewritten in
  // draw order each frame alongside the instance matrices. The
  // alpha scale carries the centre-distance fade (× back-shell
  // factor on the interior mesh), computed on the CPU per instance.
  const makeShell = (side: THREE.Side, name: string, renderOrder: number) => {
    // Smooth silhouette from the fresnel alpha, not from
    // tessellation: 16×12 segments ≈ 350 triangles per puff.
    const geometry = new THREE.SphereGeometry(1, 16, 12);
    const dataAttribute = new THREE.InstancedBufferAttribute(
      new Float32Array(CLOUD_LAB_MAX_PUFFS * 3),
      3,
    );
    dataAttribute.setUsage(THREE.DynamicDrawUsage);
    geometry.setAttribute('aPuffData', dataAttribute);
    const puffData = attribute('aPuffData', 'vec3');
    // three flips normalWorld on back faces; the geometric normal
    // (for sun/topness) is recovered with the side sign, and the
    // fresnel uses |dot| so density is correct on either shell.
    const normalSign = side === THREE.BackSide ? -1 : 1;

    const material = new THREE.MeshBasicNodeMaterial({
      transparent: true,
      depthTest: true,
      depthWrite: false,
      fog: false,
      side,
    });
    material.colorNode = Fn(() => {
      const normal = normalize(normalWorld);
      const geoNormal = normal.mul(float(normalSign));
      const viewDir = normalize(cameraPosition.sub(positionWorld));
      const ndv = clamp(dot(normal, viewDir).abs(), 0, 1);
      // Soft volumetric-looking edge: centre dense, rim dissolves.
      const rim = pow(ndv, 1.5);
      // Per-puff procedural erosion; seed rides in an instanced
      // attribute so back-to-front sorting never changes the pattern.
      const seed = puffData.x.mul(39.7);
      const p = positionLocal.mul(1.9).add(vec3(seed, seed.mul(0.37), seed.mul(0.73)));
      const drift = uTime.mul(0.01);
      const n1 = sin(p.x.mul(2.1).add(drift))
        .mul(sin(p.y.mul(2.7)))
        .mul(sin(p.z.mul(1.9).sub(drift)));
      const n2 = sin(p.x.mul(4.7).sub(drift.mul(1.7)))
        .mul(sin(p.y.mul(5.3).add(1.7)))
        .mul(sin(p.z.mul(4.1)));
      const n3 = sin(p.x.mul(9.1).add(3.1)).mul(sin(p.z.mul(8.3).sub(1.3)));
      const noise = n1.mul(0.62).add(n2.mul(0.26)).add(n3.mul(0.07)); // -1..1
      const density = clamp(
        rim
          .mul(1.35)
          .add(noise.mul(uErosion.mul(1.25)))
          .sub(uErosion.mul(0.6)),
        0,
        1,
      );
      // Traversal fade on real fragment view distance; the
      // distance fade arrives per-instance in puffData.z.
      const viewDistance = length(positionView);
      const nearFade = smoothstep(
        float(CLOUD_LAB_NEAR_FADE_START_M),
        float(CLOUD_LAB_NEAR_FADE_END_M),
        viewDistance,
      );
      const alpha = smoothstep(0.0, 1.0, density).mul(uOpacity).mul(nearFade).mul(puffData.z);
      // Warm tops over grey-blue bases, by height inside the band
      // plus the puff's own up-facing-ness (local y, side-proof).
      const heightFrac = clamp(positionWorld.y.sub(uBaseM).div(uTopM.sub(uBaseM)), 0, 1);
      const topness = clamp(
        heightFrac.mul(0.8).add(positionLocal.y.mul(0.5).add(0.5).mul(0.35)).sub(0.08),
        0,
        1,
      );
      const sunWrap = clamp(dot(geoNormal, normalize(uSunDir)).mul(0.5).add(0.5), 0, 1);
      const shade = float(0.6).add(pow(sunWrap, 1.6).mul(0.58)).mul(puffData.y);
      const lit = mix(uBaseColor, uTopColor, topness).mul(shade);
      // Forward scattering: edges glow warm when looking toward the sun.
      const viewRay = normalize(positionWorld.sub(cameraPosition));
      const phase = pow(clamp(dot(viewRay, normalize(uSunDir)), 0, 1), 5);
      const glow = uSunTint.mul(phase.mul(float(1).sub(rim)).mul(0.8));
      return vec4(lit.add(glow), alpha);
    })();

    const mesh = new THREE.InstancedMesh(geometry, material, CLOUD_LAB_MAX_PUFFS);
    mesh.name = name;
    mesh.frustumCulled = false;
    // After the native lightweight layer (4); that layer is hidden
    // while these objects are active. Interior shells (6) composite
    // after front shells (5): the far wall hazes what is beyond it.
    mesh.renderOrder = renderOrder;
    mesh.count = 0;
    group.add(mesh);
    return { geometry, material, mesh, dataAttribute };
  };

  const front = makeShell(THREE.FrontSide, 'CloudLabPuffs', 5);
  const back = makeShell(THREE.BackSide, 'CloudLabPuffInteriors', 6);
  scene.add(group);

  const matrix = new THREE.Matrix4();
  const position = new THREE.Vector3();
  const quaternion = new THREE.Quaternion();
  const euler = new THREE.Euler();
  const scale = new THREE.Vector3();
  for (const shell of [front, back]) {
    for (let i = 0; i < CLOUD_LAB_MAX_PUFFS; i++) {
      shell.dataAttribute.setXYZ(i, 0, 1, 0);
      shell.mesh.setMatrixAt(i, matrix.makeScale(0.001, 0.001, 0.001));
    }
  }

  const layouts = new Map<CloudLabPreset['cloud'], CloudLabPuff[]>();
  const layoutFor = (family: CloudLabPreset['cloud']): CloudLabPuff[] => {
    let layout = layouts.get(family);
    if (!layout) {
      layout = generateCloudLabLayout(CLOUD_LAB_DEPTH_SPECS[family]);
      layouts.set(family, layout);
    }
    return layout;
  };

  let driftX = 0;
  let driftZ = 0;
  let lastElapsed: number | null = null;
  let coloursSnapped = false;
  const targetTop = new THREE.Color();
  const targetBase = new THREE.Color();
  const targetSun = new THREE.Color();

  // Pooled placement records: reused every frame, never allocated
  // in the frame loop. `placed` length is managed manually.
  interface PlacedPuff {
    active: boolean;
    puff: CloudLabPuff | null;
    x: number;
    z: number;
    distSq: number;
    alphaScale: number;
    score: number;
    backFactor: number;
  }
  const placed: PlacedPuff[] = Array.from({ length: CLOUD_LAB_MAX_PUFFS }, () => ({
    active: false,
    puff: null,
    x: 0,
    z: 0,
    distSq: 0,
    alphaScale: 0,
    score: 0,
    backFactor: 0,
  }));
  // Inactive pool records always sort last, so the fixed-size pool
  // array itself is the sort buffer (no slice, no allocation).
  const byDistanceDesc = (a: PlacedPuff, b: PlacedPuff): number =>
    a.active === b.active ? b.distSq - a.distSq : a.active ? -1 : 1;
  const byScoreDesc = (a: PlacedPuff, b: PlacedPuff): number =>
    a.active === b.active ? b.score - a.score : a.active ? -1 : 1;

  const writeInstance = (
    shell: typeof front,
    index: number,
    record: PlacedPuff,
    alphaScale: number,
  ): void => {
    const puff = record.puff!;
    position.set(record.x, puff.yM, record.z);
    euler.set(0, puff.rotY, 0);
    quaternion.setFromEuler(euler);
    scale.set(puff.scaleX, puff.scaleY, puff.scaleZ);
    matrix.compose(position, quaternion, scale);
    shell.mesh.setMatrixAt(index, matrix);
    const shadeVar = 0.85 + 0.3 * ((puff.seed * 7.13) % 1);
    shell.dataAttribute.setXYZ(index, puff.seed, shadeVar, alphaScale);
  };

  return {
    group,
    shiftOrigin(shiftX, shiftZ) {
      // Camera/subject translate by (−shiftX, −shiftZ); moving the
      // drift the same way makes wrap(cluster + drift, camera)
      // translate identically, so the field does not teleport.
      driftX -= shiftX;
      driftZ -= shiftZ;
    },
    update(input) {
      const spec = CLOUD_LAB_DEPTH_SPECS[input.preset.cloud];
      const layout = layoutFor(input.preset.cloud);
      const dt =
        lastElapsed === null ? 0 : Math.min(0.1, Math.max(0, input.elapsedSeconds - lastElapsed));
      lastElapsed = input.elapsedSeconds;
      // Slow world drift with the preset wind, integrated so a
      // preset switch never teleports the field.
      const driftSpeed = input.preset.wind * 6;
      driftX += driftSpeed * 0.8 * dt;
      driftZ -= driftSpeed * 0.6 * dt;
      uTime.value = input.elapsedSeconds;

      // Palette/opacity ease toward the preset so cycling presets
      // or crossing a sun-palette boundary never pops.
      const palette = CLOUD_LAB_PALETTES[input.preset.lighting];
      targetTop.setRGB(palette.top[0], palette.top[1], palette.top[2]);
      targetBase.setRGB(palette.base[0], palette.base[1], palette.base[2]);
      targetSun.setRGB(palette.sun[0], palette.sun[1], palette.sun[2]);
      const targetOpacity = Math.min(
        0.97,
        (spec.opacity * Math.min(1.35, Math.max(0.7, input.preset.density))) / 1.15,
      );
      if (!coloursSnapped) {
        uTopColor.value.copy(targetTop);
        uBaseColor.value.copy(targetBase);
        uSunTint.value.copy(targetSun);
        uOpacity.value = targetOpacity;
        uErosion.value = spec.erosion;
        coloursSnapped = true;
      } else {
        const k = 1 - Math.exp(-dt * 2.2);
        uTopColor.value.lerp(targetTop, k);
        uBaseColor.value.lerp(targetBase, k);
        uSunTint.value.lerp(targetSun, k);
        uOpacity.value += (targetOpacity - uOpacity.value) * k;
        uErosion.value += (spec.erosion - uErosion.value) * k;
      }
      uBaseM.value = spec.baseM;
      uTopM.value = spec.topM;
      const el = THREE.MathUtils.clamp(input.sunElevationDeg, -12, 75) * THREE.MathUtils.DEG2RAD;
      const az = input.sunAzimuthDeg * THREE.MathUtils.DEG2RAD;
      uSunDir.value
        .set(Math.cos(el) * Math.sin(az), Math.sin(el), -Math.cos(el) * Math.cos(az))
        .normalize();

      const visibleFraction = cloudLabVisibleFraction(input.coverage);
      const cam = input.cameraPos;
      for (const record of placed) record.active = false;
      let placedCount = 0;
      for (const puff of layout) {
        if (puff.rank > visibleFraction) continue;
        const x = wrapCloudLabCoord(puff.clusterX + driftX, cam.x, spec.tileM) + puff.offsetX;
        const z = wrapCloudLabCoord(puff.clusterZ + driftZ, cam.z, spec.tileM) + puff.offsetZ;
        const dx = x - cam.x;
        const dy = puff.yM - cam.y;
        const dz = z - cam.z;
        const centreDistanceM = Math.hypot(dx, dy, dz);
        // Centre-distance fade, seam-safe for this puff's offset:
        // fully faded puffs are not drawn at all.
        if (centreDistanceM >= cloudLabCentreFadeEndM(spec, puff.offsetMagM)) continue;
        const alphaScale = cloudLabCentreFade(centreDistanceM, spec, puff.offsetMagM);
        if (alphaScale <= 0) continue;
        const record = placed[placedCount++]!;
        record.active = true;
        record.puff = puff;
        record.x = x;
        record.z = z;
        record.distSq = centreDistanceM * centreDistanceM;
        record.alphaScale = alphaScale;
        record.score = cloudLabScreenScore(Math.max(puff.scaleX, puff.scaleY), centreDistanceM);
        record.backFactor = cloudLabBackShellFactor(cloudLabEllipsoidQ(dx, dy, dz, puff));
      }
      // Adaptive quality keeps the largest screen footprints
      // (angular size), then everything composites back-to-front.
      const quality = Math.min(1, Math.max(0.2, input.qualityFraction));
      if (quality < 1 && placedCount > 0) {
        placed.sort(byScoreDesc);
        const keep = Math.min(placedCount, Math.ceil(placedCount * quality));
        for (let index = keep; index < placedCount; index++) placed[index]!.active = false;
        placedCount = keep;
      }
      placed.sort(byDistanceDesc);

      let backCount = 0;
      for (let index = 0; index < placedCount; index++) {
        const record = placed[index]!;
        writeInstance(front, index, record, record.alphaScale);
        if (record.backFactor > 0.02) {
          writeInstance(
            back,
            backCount++,
            record,
            record.alphaScale * record.backFactor * CLOUD_LAB_BACK_SHELL_ALPHA,
          );
        }
      }
      front.mesh.count = placedCount;
      back.mesh.count = backCount;
      front.mesh.instanceMatrix.needsUpdate = true;
      back.mesh.instanceMatrix.needsUpdate = true;
      front.dataAttribute.needsUpdate = true;
      back.dataAttribute.needsUpdate = true;

      const totalClusters = spec.grid * spec.grid;
      return {
        drawn: placedCount,
        backShells: backCount,
        totalPuffs: layout.length,
        visibleClusters: Math.round(visibleFraction * totalClusters),
        totalClusters,
        spec,
      };
    },
    dispose() {
      scene.remove(group);
      for (const shell of [front, back]) {
        shell.geometry.dispose();
        shell.material.dispose();
        shell.mesh.dispose();
      }
    },
  };
}
