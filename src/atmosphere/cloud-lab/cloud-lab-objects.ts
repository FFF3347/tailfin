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
  positionGeometry,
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
  cloudLabPeakOpacity,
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
 * Shading is procedural TSL, no texture and no raymarch
 * (« cotonneux » lot): a broad fresnel body reshaped only by
 * low-frequency billow waves (three directional sines across the
 * whole puff, per-puff seed) and an inward-only vertex billow of
 * the same scale, so silhouettes read as cauliflower lobes, never
 * as plain ellipsoids. There is deliberately no high-frequency
 * noise, hash or dithering term: the previous product-of-sines
 * erosion (up to ≈17 rad/unit after its 1.9× domain scale,
 * ±0.5 density) speckled every puff
 * with visible grain.
 *
 * Coordinate-space trap (reviewer blocker, fixed): in three TSL
 * `positionLocal` is POST-instance — instancedMesh() assigns
 * instanceMatrix × position into it before positionNode runs —
 * so it is in metres and includes the puff centre (kilometres
 * from the origin). Reading it as unit-sphere coordinates made
 * the billow a ≈3–4.5 rad-per-METRE wave (grain, phase tied to
 * the centre), saturated topness (local y = altitude in metres),
 * and scaled the vertex dent toward the world origin instead of
 * the puff centre. Unit-sphere terms (billow, topness) therefore
 * read `positionGeometry` (pre-instance attribute, radius 1),
 * and the dent — which must run in post-instance space — is
 * centre-relative via the aPuffCentre instanced attribute:
 * centre + (positionLocal − centre) × (1 − dent), never
 * positionLocal × (1 − dent). One lobe stays translucent
 * (cloudLabPeakOpacity); cotton density builds from overlapping
 * lobes. Warm lit tops over lifted blue-grey bases by world
 * height in the band, wrap sun lighting with a warm sun-facing
 * tint plus a gentle forward-scattering edge glow.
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
 * shell of puffs the camera is inside or entering only
 * (ellipsoid q < 1.5, alpha ramped by q, 0.2× front alpha), so
 * inside a puff the far wall is a soft haze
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
    // Smooth silhouette from the fresnel alpha and the vertex
    // billow, not from tessellation alone: 20×14 segments
    // ≈ 540 triangles per puff, still one instanced draw.
    const geometry = new THREE.SphereGeometry(1, 20, 14);
    const dataAttribute = new THREE.InstancedBufferAttribute(
      new Float32Array(CLOUD_LAB_MAX_PUFFS * 3),
      3,
    );
    dataAttribute.setUsage(THREE.DynamicDrawUsage);
    geometry.setAttribute('aPuffData', dataAttribute);
    const puffData = attribute('aPuffData', 'vec3');
    // Puff centre in metres (the instance-matrix translation),
    // rewritten alongside the matrix in writeInstance. The vertex
    // dent runs post-instance, so it needs the centre explicitly
    // to shrink toward the puff, not toward the world origin.
    const centreAttribute = new THREE.InstancedBufferAttribute(
      new Float32Array(CLOUD_LAB_MAX_PUFFS * 3),
      3,
    );
    centreAttribute.setUsage(THREE.DynamicDrawUsage);
    geometry.setAttribute('aPuffCentre', centreAttribute);
    const puffCentre = attribute('aPuffCentre', 'vec3');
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
    // Low-frequency billow, shared by the vertex displacement and
    // the fragment density: three directional sine waves whose
    // wavelength spans the puff (≈ 3.4–4.5 rad per unit sphere
    // after the 1.15× domain scale), phase-shifted by the per-puff seed in
    // the instanced attribute so back-to-front sorting never
    // changes the pattern. A sum of broad waves cannot speckle:
    // no product grid, no hash, no dithering — no grain.
    // Domain is positionGeometry (pre-instance unit sphere), NOT
    // positionLocal: the latter is post-instance metres including
    // the puff centre, which turned these waves into per-metre
    // grain whose phase depended on where the puff sits.
    const billowNode = () => {
      const seedPhase = puffData.x.mul(23.7);
      const drift = uTime.mul(0.008);
      const p = positionGeometry.mul(1.15);
      return sin(
        dot(p, vec3(1.7, 2.3, 0.9))
          .add(seedPhase)
          .add(drift),
      )
        .mul(0.52)
        .add(
          sin(
            dot(p, vec3(-2.6, 1.1, 2.0))
              .sub(seedPhase.mul(0.63))
              .sub(drift.mul(0.7)),
          ).mul(0.31),
        )
        .add(
          sin(
            dot(p, vec3(0.8, -3.1, 2.2))
              .add(seedPhase.mul(1.37))
              .add(1.7),
          ).mul(0.17),
        );
    };
    // Cauliflower silhouette: dent the sphere inward by the same
    // billow (≤ 13 % of the radius). Inward only, so the puff can
    // never grow past its layout scale — the announced altitude
    // band containment stays geometrically true.
    // positionNode is evaluated AFTER instancing, so positionLocal
    // here is the post-instance vertex in metres (centre included):
    // the dent must shrink the centre-relative offset only.
    // positionLocal × (1 − dent) would drag every vertex up to
    // 13 % of its distance to the world origin (hundreds of
    // metres, altitude band included) — never write that.
    material.positionNode = Fn(() => {
      const dent = smoothstep(float(-0.75), float(0.9), billowNode()).mul(0.13);
      const offsetFromCentre = positionLocal.sub(puffCentre);
      return puffCentre.add(offsetFromCentre.mul(float(1).sub(dent)));
    })();
    material.colorNode = Fn(() => {
      const normal = normalize(normalWorld);
      const geoNormal = normal.mul(float(normalSign));
      const viewDir = normalize(cameraPosition.sub(positionWorld));
      const ndv = clamp(dot(normal, viewDir).abs(), 0, 1);
      const billow = billowNode();
      // Cotton density (pure mirror: cloudLabCottonDensity): broad
      // fresnel body, billow shifts it by at most erosion × 0.34,
      // and the rim gate dissolves the silhouette to alpha 0
      // whatever the billow does — soft edges, no ellipsoid outline.
      const body = pow(ndv, 1.2);
      const density = smoothstep(
        float(0.06),
        float(0.86),
        body.add(billow.mul(uErosion).mul(0.34)),
      ).mul(smoothstep(float(0), float(0.3), ndv));
      // Traversal fade on real fragment view distance; the
      // distance fade arrives per-instance in puffData.z.
      const viewDistance = length(positionView);
      const nearFade = smoothstep(
        float(CLOUD_LAB_NEAR_FADE_START_M),
        float(CLOUD_LAB_NEAR_FADE_END_M),
        viewDistance,
      );
      const alpha = density.mul(uOpacity).mul(nearFade).mul(puffData.z);
      // Warm tops over lifted blue-grey bases, by height inside the
      // band plus the puff's own up-facing-ness (unit-sphere y from
      // positionGeometry, −1..1, side-proof; instance rotation is
      // yaw-only so it stays world-up), eased so the gradient never
      // bands. positionLocal.y would be altitude in metres and
      // saturate topness to 1 everywhere.
      const heightFrac = clamp(positionWorld.y.sub(uBaseM).div(uTopM.sub(uBaseM)), 0, 1);
      const topnessRaw = clamp(
        heightFrac.mul(0.72).add(positionGeometry.y.mul(0.5).add(0.5).mul(0.38)).sub(0.05),
        0,
        1,
      );
      const topness = smoothstep(float(0.08), float(0.92), topnessRaw);
      // Wrap sun lighting with a lifted shadow side: bases stay
      // luminous blue-grey instead of flattening into a grey veil.
      // The billow adds a whisper of internal modelling (±7 %).
      const sunWrap = clamp(dot(geoNormal, normalize(uSunDir)).mul(0.5).add(0.5), 0, 1);
      const shade = float(0.8)
        .add(pow(sunWrap, 1.5).mul(0.38))
        .mul(puffData.y)
        .mul(float(1).add(billow.mul(0.07)));
      const sunFacing = uSunTint.mul(pow(sunWrap, 3).mul(0.1));
      const lit = mix(uBaseColor, uTopColor, topness).mul(shade).add(sunFacing);
      // Forward scattering: edges glow warm when looking toward
      // the sun, kept gentle so it never reads as a halo veil.
      const viewRay = normalize(positionWorld.sub(cameraPosition));
      const phase = pow(clamp(dot(viewRay, normalize(uSunDir)), 0, 1), 5);
      const glow = uSunTint.mul(phase.mul(float(1).sub(body)).mul(0.42));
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
    return { geometry, material, mesh, dataAttribute, centreAttribute };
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
      shell.centreAttribute.setXYZ(i, 0, 0, 0);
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
    // Narrow per-puff shade spread: wide spreads made each lobe
    // read as a separate flat ellipsoid patch.
    const shadeVar = 0.94 + 0.12 * ((puff.seed * 7.13) % 1);
    shell.dataAttribute.setXYZ(index, puff.seed, shadeVar, alphaScale);
    // Same translation as the instance matrix above: the vertex
    // dent shrinks toward this centre, in the same draw order.
    shell.centreAttribute.setXYZ(index, record.x, puff.yM, record.z);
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
      const targetOpacity = cloudLabPeakOpacity(spec.opacity, input.preset.density);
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
      front.centreAttribute.needsUpdate = true;
      back.centreAttribute.needsUpdate = true;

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
