import * as THREE from 'three/webgpu';
import { Fn, clamp, float, mix, positionLocal, pow, sin, uniform, vec3, vec4 } from 'three/tsl';
import { airlinerRig } from '../a350/paint';
import type { Airframe, AssemblyContext } from '../../runtime';

/**
 * Mirage 2000 reference dimensions (metres). The procedural model, the hangar
 * preview framing and the start-menu silhouette all share these proportions:
 * length 14.36 m, wingspan 9.13 m, low delta wing, lateral semicircular
 * intakes, single fin. Forward is -Z, up is +Y.
 */
export const MIRAGE_DIMENSIONS = { lengthM: 14.36, spanM: 9.13 } as const;

function material(name: string, color: number, metalness = 0.35, roughness = 0.42) {
  const value = new THREE.MeshStandardMaterial({ color, metalness, roughness });
  value.name = name;
  return value;
}

/** Flat extruded plate from 2D points; gives wings/fin real thickness. */
function plate(
  parent: THREE.Object3D,
  name: string,
  points: readonly (readonly [number, number])[],
  thickness: number,
  mat: THREE.Material,
) {
  const shape = new THREE.Shape();
  points.forEach(([x, y], index) => {
    if (index === 0) shape.moveTo(x, y);
    else shape.lineTo(x, y);
  });
  shape.closePath();
  const geometry = new THREE.ExtrudeGeometry(shape, {
    depth: thickness,
    bevelEnabled: false,
  });
  const mesh = new THREE.Mesh(geometry, mat);
  mesh.name = name;
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  parent.add(mesh);
  return mesh;
}

function controlSurface(
  parent: THREE.Object3D,
  name: string,
  x: number,
  y: number,
  z: number,
  length: number,
  width: number,
  mat: THREE.Material,
) {
  const pivot = new THREE.Group();
  pivot.name = name;
  pivot.position.set(x, y, z);
  pivot.userData['hinge'] = name.startsWith('JetPitch') ? [1, 0, 0] : [0, 1, 0];
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(length, 0.07, width), mat);
  mesh.castShadow = true;
  pivot.add(mesh);
  parent.add(pivot);
  return pivot;
}

function roundel(parent: THREE.Object3D, x: number, y: number, z: number, radius: number) {
  const rings: ReadonlyArray<readonly [number, number]> = [
    [1, 0x24457e],
    [0.66, 0xf2f4f6],
    [0.34, 0xc0392b],
  ];
  rings.forEach(([scale, color], index) => {
    const disc = new THREE.Mesh(
      new THREE.CircleGeometry(radius * scale, 24),
      material('Roundel', color, 0.1, 0.6),
    );
    disc.rotation.x = -Math.PI / 2;
    disc.position.set(x, y + index * 0.004, z);
    parent.add(disc);
  });
}

/** Lightweight procedural Mirage 2000 airframe; no external model download is required. */
export async function assemble({
  card,
  params,
}: AssemblyContext<'mirage-2000'>): Promise<Airframe> {
  const root = new THREE.Group();
  root.name = 'Mirage2000';
  const body = new THREE.Group();
  body.name = 'Airframe';
  const deck = new THREE.Group();
  deck.name = 'FlightDeck';
  root.add(body, deck);

  const skin = material('Skin', 0xb9c2ca, 0.62, 0.34);
  const wing = material('Wing', 0xaeb8c2, 0.58, 0.39);
  const fin = material('Fin', 0x7d8996, 0.58, 0.36);
  const dark = material('Engine', 0x1c2126, 0.72, 0.3);
  const glass = new THREE.MeshPhysicalMaterial({
    color: 0x24465d,
    metalness: 0.35,
    roughness: 0.12,
    transparent: true,
    opacity: 0.72,
    clearcoat: 1,
  });
  glass.name = 'Glass';

  // Fuselage as a lathed profile: pointed radome, slim waist, round tailpipe.
  // Lathe station +Y becomes -Z (nose) after the rotation below.
  const profile: ReadonlyArray<readonly [number, number]> = [
    [0.5, -6.7],
    [0.62, -5.6],
    [0.7, -3.4],
    [0.72, -0.6],
    [0.68, 1.8],
    [0.58, 3.6],
    [0.46, 5.0],
    [0.3, 6.1],
    [0.13, 6.85],
    [0.02, 7.18],
  ];
  const fuselage = new THREE.Mesh(
    new THREE.LatheGeometry(
      profile.map(([radius, station]) => new THREE.Vector2(radius, station)),
      24,
    ),
    skin,
  );
  fuselage.name = 'Fuselage';
  fuselage.rotation.x = -Math.PI / 2;
  fuselage.scale.set(0.94, 1.06, 1);
  fuselage.castShadow = fuselage.receiveShadow = true;
  body.add(fuselage);

  // Pitot probe on the radome tip.
  const pitot = new THREE.Mesh(new THREE.CylinderGeometry(0.016, 0.03, 0.85, 8), dark);
  pitot.name = 'Pitot';
  pitot.rotation.x = Math.PI / 2;
  pitot.position.set(0, 0, -7.55);
  body.add(pitot);

  // Low delta wing: span 9.13 m, root chord from z=-2.0 to z=5.9.
  const halfSpan = MIRAGE_DIMENSIONS.spanM / 2;
  const delta = plate(
    body,
    'DeltaWing',
    [
      [0, -2.0],
      [-halfSpan, 3.1],
      [-halfSpan, 4.55],
      [0, 5.9],
      [halfSpan, 4.55],
      [halfSpan, 3.1],
    ],
    0.14,
    wing,
  );
  delta.rotation.x = Math.PI / 2;
  delta.position.y = -0.24;

  // French roundels on the upper wing, as on the real aircraft.
  roundel(body, -3.1, -0.225, 3.55, 0.52);
  roundel(body, 3.1, -0.225, 3.55, 0.52);

  // Semicircular lateral intakes with dark inlet faces and splitter plates.
  for (const side of [-1, 1] as const) {
    const intake = new THREE.Mesh(
      new THREE.CylinderGeometry(0.47, 0.4, 3.6, 18, 1, false, 0, Math.PI),
      skin,
    );
    intake.name = side < 0 ? 'IntakeL' : 'IntakeR';
    // Axis must stay longitudinal (Z): rotating about Z as well laid the
    // half-cylinders across the fuselage as a transverse parasite bar.
    intake.rotation.set(Math.PI / 2, 0, side < 0 ? Math.PI : 0);
    intake.position.set(side * 0.66, -0.1, 0.55);
    intake.castShadow = intake.receiveShadow = true;
    body.add(intake);
    const inlet = new THREE.Mesh(new THREE.CircleGeometry(0.38, 20), dark);
    inlet.name = side < 0 ? 'InletL' : 'InletR';
    inlet.scale.set(0.62, 1, 1);
    inlet.position.set(side * 0.72, -0.1, -1.26);
    inlet.rotation.y = Math.PI;
    body.add(inlet);
  }

  // Single swept fin; shape X is -Z after the Y rotation, shape Y is height.
  const finMesh = plate(
    body,
    'VerticalFin',
    [
      [-5.9, 0.35],
      [-2.1, 0.45],
      [-4.35, 2.75],
      [-5.55, 2.75],
    ],
    0.11,
    fin,
  );
  finMesh.rotation.y = Math.PI / 2;
  finMesh.position.x = 0.055;

  // Slim teardrop canopy and spine fairing behind it.
  const canopy = new THREE.Mesh(new THREE.SphereGeometry(1, 20, 14), glass);
  canopy.name = 'Canopy';
  canopy.scale.set(0.4, 0.48, 1.32);
  canopy.position.set(0, 0.58, -3.85);
  canopy.castShadow = true;
  body.add(canopy);
  const spine = new THREE.Mesh(new THREE.CylinderGeometry(0.3, 0.42, 3.4, 14), skin);
  spine.name = 'Spine';
  spine.rotation.x = Math.PI / 2;
  spine.scale.set(0.8, 1, 0.72);
  spine.position.set(0, 0.52, -0.7);
  body.add(spine);

  const cockpitCanopy = canopy.clone();
  cockpitCanopy.scale.multiplyScalar(0.985);
  deck.add(cockpitCanopy);
  const seat = new THREE.Mesh(
    new THREE.BoxGeometry(0.46, 0.76, 0.52),
    material('Cockpit', 0x252a30, 0.15, 0.78),
  );
  seat.position.set(0, 0.38, -3.1);
  deck.add(seat);
  // Procedural Mirage-style cockpit (original geometry, no downloaded
  // asset): glareshield, HUD, instrument panel with screens and gauges,
  // side consoles, stick and throttle, canopy frame and nose ahead.
  const panelMat = material('CockpitPanel', 0x20262c, 0.2, 0.72);
  const consoleMat = material('CockpitConsole', 0x2b333b, 0.2, 0.68);
  const screenMat = new THREE.MeshBasicMaterial({ color: 0x12333a });
  screenMat.name = 'CockpitScreen';
  const hudMat = new THREE.MeshBasicMaterial({
    color: 0x7fd8c9,
    transparent: true,
    opacity: 0.22,
    side: THREE.DoubleSide,
    depthWrite: false,
  });
  hudMat.name = 'CockpitHudGlass';
  const addBox = (
    name: string,
    size: readonly [number, number, number],
    pos: readonly [number, number, number],
    mat: THREE.Material,
    rotX = 0,
  ) => {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(size[0], size[1], size[2]), mat);
    mesh.name = name;
    mesh.position.set(pos[0], pos[1], pos[2]);
    mesh.rotation.x = rotX;
    deck.add(mesh);
    return mesh;
  };
  addBox('CockpitGlareshield', [0.86, 0.09, 0.62], [0, 0.86, -3.95], panelMat, -0.1);
  addBox('CockpitPanel', [0.82, 0.62, 0.1], [0, 0.52, -3.98], panelMat, 0.16);
  addBox('CockpitScreenL', [0.24, 0.2, 0.02], [-0.24, 0.62, -3.91], screenMat, 0.16);
  addBox('CockpitScreenR', [0.24, 0.2, 0.02], [0.24, 0.62, -3.91], screenMat, 0.16);
  addBox('CockpitScreenC', [0.2, 0.24, 0.02], [0, 0.4, -3.9], screenMat, 0.16);
  for (const [gx, gy] of [
    [-0.3, 0.36],
    [-0.12, 0.36],
    [0.12, 0.36],
    [0.3, 0.36],
    [0, 0.68],
  ] as const) {
    const gauge = new THREE.Mesh(new THREE.CircleGeometry(0.055, 20), screenMat);
    gauge.name = 'CockpitGauge';
    gauge.position.set(gx, gy, -3.9);
    gauge.rotation.x = 0.16;
    deck.add(gauge);
  }
  const hudGlass = new THREE.Mesh(new THREE.PlaneGeometry(0.34, 0.3), hudMat);
  hudGlass.name = 'CockpitHud';
  hudGlass.position.set(0, 1.08, -4.08);
  hudGlass.rotation.x = -0.12;
  deck.add(hudGlass);
  addBox('CockpitHudFrameTop', [0.38, 0.03, 0.03], [0, 1.24, -4.1], panelMat);
  addBox('CockpitHudFrameL', [0.03, 0.32, 0.03], [-0.18, 1.08, -4.08], panelMat);
  addBox('CockpitHudFrameR', [0.03, 0.32, 0.03], [0.18, 1.08, -4.08], panelMat);
  addBox('CockpitConsoleL', [0.2, 0.16, 1.15], [-0.46, 0.42, -3.35], consoleMat);
  addBox('CockpitConsoleR', [0.2, 0.16, 1.15], [0.46, 0.42, -3.35], consoleMat);
  addBox('CockpitThrottle', [0.07, 0.16, 0.22], [-0.46, 0.56, -3.55], panelMat, -0.35);
  const stick = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.035, 0.42, 10), panelMat);
  stick.name = 'CockpitStick';
  stick.position.set(0, 0.42, -3.45);
  stick.rotation.x = 0.22;
  deck.add(stick);
  addBox('CockpitStickGrip', [0.07, 0.16, 0.09], [0, 0.64, -3.5], panelMat, 0.22);
  for (const side of [-1, 1] as const) {
    const arch = addBox(
      side < 0 ? 'CanopyFrameL' : 'CanopyFrameR',
      [0.045, 0.72, 0.06],
      [side * 0.36, 0.82, -4.28],
      panelMat,
      0.5,
    );
    arch.rotation.z = side * -0.28;
  }
  addBox('CanopyFrameTop', [0.72, 0.045, 0.06], [0, 1.14, -4.42], panelMat, 0.5);
  const nose = new THREE.Mesh(new THREE.ConeGeometry(0.34, 2.6, 16), skin);
  nose.name = 'CockpitNose';
  nose.rotation.x = -Math.PI / 2;
  nose.scale.set(1, 1, 0.72);
  nose.position.set(0, 0.28, -5.55);
  deck.add(nose);

  const eye = new THREE.Object3D();
  eye.name = 'Pilot_Eye_Anchor';
  eye.position.set(0, 1.02, -3.15);
  deck.add(eye);

  // Tailpipe with a dark nozzle interior.
  const exhaust = new THREE.Mesh(new THREE.CylinderGeometry(0.44, 0.52, 1.05, 20), dark);
  exhaust.name = 'Exhaust';
  exhaust.rotation.x = Math.PI / 2;
  exhaust.position.set(0, 0, 6.68);
  body.add(exhaust);
  const nozzle = new THREE.Mesh(new THREE.CircleGeometry(0.4, 20), material('Nozzle', 0x0b0e11));
  nozzle.position.set(0, 0, 7.21);
  body.add(nozzle);

  // Elevons and flaps sit on the delta trailing edge, inside the real span.
  const control = material('ControlSurface', 0x8995a0, 0.52, 0.42);
  controlSurface(body, 'JetRollL3', -3.35, -0.28, 4.42, 2.1, 0.62, control);
  controlSurface(body, 'JetRollR3', 3.35, -0.28, 4.42, 2.1, 0.62, control);
  controlSurface(body, 'JetFlapL1', -1.55, -0.28, 5.28, 1.7, 0.55, control);
  controlSurface(body, 'JetFlapR1', 1.55, -0.28, 5.28, 1.7, 0.55, control);
  controlSurface(body, 'JetPitchL', -0.5, -0.28, 5.72, 0.75, 0.5, control);
  controlSurface(body, 'JetPitchR', 0.5, -0.28, 5.72, 0.75, 0.5, control);
  const rudder = new THREE.Group();
  rudder.name = 'JetYaw';
  rudder.position.set(0, 1.55, 5.45);
  rudder.userData['hinge'] = [0, 1, 0];
  const rudderMesh = new THREE.Mesh(new THREE.BoxGeometry(0.09, 2.1, 0.66), control);
  rudderMesh.castShadow = true;
  rudder.add(rudderMesh);
  body.add(rudder);

  // Required animation anchors; this single-engine fighter has no propellers.
  const rotorL = new THREE.Object3D();
  rotorL.name = 'Rotor_L';
  const rotorR = new THREE.Object3D();
  rotorR.name = 'Rotor_R';
  body.add(rotorL, rotorR);


  // Afterburner flame, procedural and sober: in daylight a dry military
  // engine shows almost nothing, so the plume only appears in reheat
  // (throttle above ~0.72), blue core, orange sheath, shock diamonds.
  const flameIntensity = uniform(0);
  const flameTime = uniform(0);
  const flameMaterial = (core: boolean) => {
    const mat = new THREE.MeshBasicNodeMaterial({
      transparent: true,
      depthWrite: false,
      fog: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
    });
    mat.colorNode = Fn(() => {
      const t = clamp(positionLocal.y.div(3.2).add(0.5), 0, 1); // 0 nozzle, 1 tip
      const flicker = sin(flameTime.mul(47).add(t.mul(14))).mul(0.08)
        .add(sin(flameTime.mul(31).sub(t.mul(9))).mul(0.06)).add(1);
      const diamonds = sin(t.mul(38).sub(flameTime.mul(6))).mul(0.5).add(0.5);
      const body = pow(float(1).sub(t), core ? 1.1 : 1.7);
      const alpha = body.mul(flameIntensity).mul(flicker)
        .mul(core ? 0.85 : 0.4)
        .mul(float(0.75).add(diamonds.mul(core ? 0.45 : 0.2)));
      const hot = core ? vec3(0.75, 0.88, 1) : vec3(1, 0.72, 0.38);
      const cool = core ? vec3(0.25, 0.45, 1) : vec3(1, 0.32, 0.08);
      return vec4(mix(hot, cool, t), alpha);
    })();
    return mat;
  };
  const flameGroup = new THREE.Group();
  flameGroup.name = 'AfterburnerFlame';
  const sheath = new THREE.Mesh(new THREE.ConeGeometry(0.4, 3.2, 24, 1, true), flameMaterial(false));
  sheath.rotation.x = Math.PI / 2;
  sheath.position.z = 1.6;
  const coreCone = new THREE.Mesh(new THREE.ConeGeometry(0.24, 3.2, 20, 1, true), flameMaterial(true));
  coreCone.rotation.x = Math.PI / 2;
  coreCone.position.z = 1.6;
  const flameLight = new THREE.PointLight(0xff8c3a, 0, 14, 2);
  flameLight.position.z = 0.8;
  flameGroup.add(sheath, coreCone, flameLight);
  flameGroup.position.set(0, 0, 7.18);
  flameGroup.visible = false;
  body.add(flameGroup);

  body.traverse((object) => {
    if (object instanceof THREE.Mesh) {
      object.castShadow = true;
      object.receiveShadow = true;
    }
  });

  sheath.castShadow = sheath.receiveShadow = false;
  coreCone.castShadow = coreCone.receiveShadow = false;
  const rig = airlinerRig(card.model, card.tag);
  let reheat = 0;
  const update = (telemetry?: { throttle: number }, dt = 0, elapsed = 0) => {
    const cockpit = params.cameraMode === 'cockpit';
    deck.visible = cockpit;
    body.visible = !cockpit;
    const target = telemetry ? THREE.MathUtils.smoothstep(telemetry.throttle, 0.72, 1) : 0;
    reheat += (target - reheat) * Math.min(1, dt * 6 + (dt === 0 ? 1 : 0));
    flameIntensity.value = reheat;
    flameTime.value = elapsed;
    flameGroup.visible = reheat > 0.02;
    flameGroup.scale.set(0.85 + reheat * 0.3, 0.85 + reheat * 0.3, 0.45 + reheat * 0.85);
    flameLight.intensity = reheat * 26;
  };
  update();
  return { root, exterior: body, rig, update };
}
