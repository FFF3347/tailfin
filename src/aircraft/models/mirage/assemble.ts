import * as THREE from 'three/webgpu';
import { airlinerRig } from '../a350/paint';
import type { Airframe, AssemblyContext } from '../../runtime';

function material(name: string, color: number, metalness = 0.35, roughness = 0.42) {
  const value = new THREE.MeshStandardMaterial({ color, metalness, roughness });
  value.name = name;
  return value;
}

function addShape(
  parent: THREE.Object3D,
  name: string,
  points: readonly (readonly [number, number])[],
  mat: THREE.Material,
  rotationX = Math.PI / 2,
) {
  const shape = new THREE.Shape();
  points.forEach(([x, y], index) => {
    if (index === 0) shape.moveTo(x, y);
    else shape.lineTo(x, y);
  });
  shape.closePath();
  const geometry = new THREE.ShapeGeometry(shape);
  geometry.computeVertexNormals();
  const mesh = new THREE.Mesh(geometry, mat);
  mesh.name = name;
  mesh.rotation.x = rotationX;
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
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(length, 0.075, width), mat);
  mesh.castShadow = true;
  pivot.add(mesh);
  parent.add(pivot);
  return pivot;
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
  wing.side = THREE.DoubleSide;
  const dark = material('Engine', 0x252b31, 0.72, 0.3);
  const glass = new THREE.MeshPhysicalMaterial({
    color: 0x24465d,
    metalness: 0.35,
    roughness: 0.12,
    transparent: true,
    opacity: 0.68,
    clearcoat: 1,
  });
  glass.name = 'Glass';

  // Single-engine fuselage, pointed nose and broad delta wing.
  const fuselage = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.72, 12.2, 20, 1), skin);
  fuselage.name = 'Fuselage';
  fuselage.rotation.x = -Math.PI / 2;
  fuselage.position.z = -1.2;
  fuselage.castShadow = fuselage.receiveShadow = true;
  body.add(fuselage);

  const nose = new THREE.Mesh(new THREE.ConeGeometry(0.47, 3.2, 20), skin);
  nose.name = 'Radome';
  nose.rotation.x = -Math.PI / 2;
  nose.position.set(0, 0, -8.85);
  nose.castShadow = true;
  body.add(nose);

  addShape(
    body,
    'DeltaWing',
    [[0, -5.2], [-1.12, -2.6], [-7.05, 3.15], [-6.65, 4.65], [0, 2.15],
      [6.65, 4.65], [7.05, 3.15], [1.12, -2.6]],
    wing,
  );

  const finMesh = addShape(
    body,
    'VerticalFin',
    [[-1.6, 0], [1.65, 0], [0.35, 3.35]],
    fin,
    Math.PI / 2,
  );
  finMesh.rotation.set(0, Math.PI / 2, 0);
  finMesh.position.set(0, 0.75, 2.5);

  // The canopy and a simple cockpit are kept in a separate view group.
  const canopy = new THREE.Mesh(new THREE.SphereGeometry(1, 20, 14), glass);
  canopy.name = 'Canopy';
  canopy.scale.set(0.72, 0.76, 2.05);
  canopy.position.set(0, 0.79, -3.55);
  canopy.castShadow = true;
  body.add(canopy);

  const cockpitCanopy = canopy.clone();
  cockpitCanopy.scale.multiplyScalar(0.985);
  deck.add(cockpitCanopy);
  const seat = new THREE.Mesh(
    new THREE.BoxGeometry(0.48, 0.78, 0.55),
    material('Cockpit', 0x252a30, 0.15, 0.78),
  );
  seat.position.set(0, 0.45, -2.5);
  deck.add(seat);
  const eye = new THREE.Object3D();
  eye.name = 'Pilot_Eye_Anchor';
  eye.position.set(0, 1.12, -2.48);
  deck.add(eye);

  const exhaust = new THREE.Mesh(new THREE.CylinderGeometry(0.48, 0.57, 1.15, 20), dark);
  exhaust.name = 'Exhaust';
  exhaust.rotation.x = Math.PI / 2;
  exhaust.position.set(0, 0, 5.2);
  body.add(exhaust);

  // Movable elevons, flaps and rudder provide visible control-surface response.
  const control = material('ControlSurface', 0x8995a0, 0.52, 0.42);
  controlSurface(body, 'JetRollL3', -4.25, 0.045, 3.45, 3.0, 0.72, control);
  controlSurface(body, 'JetRollR3', 4.25, 0.045, 3.45, 3.0, 0.72, control);
  controlSurface(body, 'JetFlapL1', -2.7, 0.035, 2.45, 2.1, 0.55, control);
  controlSurface(body, 'JetFlapR1', 2.7, 0.035, 2.45, 2.1, 0.55, control);
  controlSurface(body, 'JetPitchL', -0.55, 0.02, 3.55, 0.8, 0.55, control);
  controlSurface(body, 'JetPitchR', 0.55, 0.02, 3.55, 0.8, 0.55, control);
  const rudder = new THREE.Group();
  rudder.name = 'JetYaw';
  rudder.position.set(0, 1.35, 3.25);
  rudder.userData['hinge'] = [0, 1, 0];
  const rudderMesh = new THREE.Mesh(new THREE.BoxGeometry(0.09, 2.2, 0.72), control);
  rudderMesh.castShadow = true;
  rudder.add(rudderMesh);
  body.add(rudder);

  // Required animation anchors; this single-engine fighter has no propellers.
  const rotorL = new THREE.Object3D();
  rotorL.name = 'Rotor_L';
  const rotorR = new THREE.Object3D();
  rotorR.name = 'Rotor_R';
  body.add(rotorL, rotorR);

  body.traverse((object) => {
    if (object instanceof THREE.Mesh) {
      object.castShadow = true;
      object.receiveShadow = true;
    }
  });

  const rig = airlinerRig(card.model, card.tag);
  const update = () => {
    const cockpit = params.cameraMode === 'cockpit';
    deck.visible = cockpit;
    body.visible = !cockpit;
  };
  update();
  return { root, exterior: body, rig, update };
}
