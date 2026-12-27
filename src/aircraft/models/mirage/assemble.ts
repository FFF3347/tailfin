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


/** Procedural painted-metal texture: camo blotches, panel lines, rivets, stencils. Original, generated at runtime, one 512px canvas. */
function skinTexture(base: string, blotch: string, line: string) {
  const c = document.createElement('canvas'); c.width = c.height = 512;
  const g = c.getContext('2d')!;
  g.fillStyle = base; g.fillRect(0,0,512,512);
  let seed = 7; const rnd = () => (seed = (seed*16807)%2147483647)/2147483647;
  g.fillStyle = blotch;
  for (let i=0;i<26;i++){ g.beginPath(); const x=rnd()*512,y=rnd()*512,r=40+rnd()*110;
    g.ellipse(x,y,r,r*0.45,rnd()*3.2,0,6.3); g.fill(); }
  g.strokeStyle = line; g.lineWidth = 1.4;
  for (let i=0;i<=8;i++){ g.beginPath(); g.moveTo(i*64,0); g.lineTo(i*64,512); g.stroke();
    g.beginPath(); g.moveTo(0,i*64); g.lineTo(512,i*64); g.stroke(); }
  g.fillStyle = line;
  for (let x=8;x<512;x+=16) for (let y=0;y<=512;y+=64){ g.beginPath(); g.arc(x,y,1.6,0,6.3); g.fill(); }
  g.font = 'bold 15px monospace'; g.fillStyle = 'rgba(30,40,50,0.55)';
  g.fillText('RESCUE', 36, 120); g.fillText('NO STEP', 330, 300); g.fillText('DANGER INTAKE', 60, 430);
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping; tex.anisotropy = 4;
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}
type CockpitTelemetry = { headingDeg:number; iasKt:number; altFt:number; vsiFpm:number; pitchDeg:number; rollDeg:number; throttle:number; rpm:number; gLoad:number; aoaDeg:number };
const pad3=(n:number)=>String(Math.round(((n%360)+360)%360)).padStart(3,'0');
function makeScreen(kind:number){
  const c=document.createElement('canvas'); c.width=c.height=256;
  const g=c.getContext('2d')!;
  const tex=new THREE.CanvasTexture(c); tex.colorSpace=THREE.SRGBColorSpace;
  const draw=(t?:CockpitTelemetry)=>{
    const hdg=t?.headingDeg??0, ias=Math.round((t?.iasKt??0)*1.852), alt=Math.round(t?.altFt??0);
    g.fillStyle='#06181d'; g.fillRect(0,0,256,256);
    g.strokeStyle='#39d8b4'; g.fillStyle='#39d8b4'; g.lineWidth=3; g.font='bold 25px monospace';
    if(kind===0){
      g.save(); g.translate(128,128); g.rotate(-(t?.rollDeg??0)*Math.PI/180);
      const py=Math.max(-60,Math.min(60,(t?.pitchDeg??0)*2));
      g.fillStyle='#123a52'; g.fillRect(-110,-110+py,220,110-py);
      g.fillStyle='#3a2c18'; g.fillRect(-110,py,220,110-py);
      g.strokeStyle='#e8f6ff'; g.beginPath(); g.moveTo(-110,py); g.lineTo(110,py); g.stroke(); g.restore();
      g.strokeStyle='#ffe14d'; g.lineWidth=4; g.beginPath(); g.moveTo(78,128); g.lineTo(112,128); g.lineTo(128,142); g.lineTo(144,128); g.lineTo(178,128); g.stroke();
      g.fillStyle='#39d8b4'; g.fillText('HDG '+pad3(hdg),58,40); g.fillText('IAS '+ias,58,238);
    } else if(kind===1){
      const thr=Math.round((t?.throttle??0)*100), rpm=Math.round(t?.rpm??0);
      g.fillText('THR '+thr+'%',58,52); g.strokeRect(28,70,200,26); g.fillRect(32,74,192*(t?.throttle??0),18);
      g.fillText('RPM '+rpm,58,140); g.fillText('G '+(t?.gLoad??1).toFixed(1),58,188);
      g.fillText('AOA '+(t?.aoaDeg??0).toFixed(0),58,236);
    } else {
      g.beginPath(); g.arc(128,128,92,0,6.3); g.stroke();
      for(let i=0;i<12;i++){const a=i*Math.PI/6; g.beginPath(); g.moveTo(128+Math.sin(a)*78,128-Math.cos(a)*78); g.lineTo(128+Math.sin(a)*92,128-Math.cos(a)*92); g.stroke();}
      const a=hdg*Math.PI/180; g.strokeStyle='#ffe14d'; g.beginPath(); g.moveTo(128,128); g.lineTo(128+Math.sin(a)*84,128-Math.cos(a)*84); g.stroke();
      g.fillStyle='#39d8b4'; g.fillText('ALT '+alt,48,40); g.fillText('VS '+Math.round(t?.vsiFpm??0),48,238);
    }
    tex.needsUpdate=true;
  };
  draw(); return {tex,draw};
}
function makeHud(){
  const c=document.createElement('canvas'); c.width=c.height=256;
  const g=c.getContext('2d')!;
  const tex=new THREE.CanvasTexture(c); tex.colorSpace=THREE.SRGBColorSpace;
  const draw=(t?:CockpitTelemetry)=>{
    g.clearRect(0,0,256,256); g.strokeStyle='#52ff8a'; g.fillStyle='#52ff8a'; g.lineWidth=3; g.font='bold 22px monospace';
    g.save(); g.translate(128,128); g.rotate(-(t?.rollDeg??0)*Math.PI/180);
    const py=Math.max(-50,Math.min(50,(t?.pitchDeg??0)*2));
    for(const dy of [-40,0,40]){ g.beginPath(); g.moveTo(-62,py+dy); g.lineTo(-22,py+dy); g.moveTo(22,py+dy); g.lineTo(62,py+dy); g.stroke(); }
    g.restore();
    g.beginPath(); g.arc(128,128,13,0,6.3); g.stroke();
    g.beginPath(); g.moveTo(96,128); g.lineTo(115,128); g.moveTo(141,128); g.lineTo(160,128); g.moveTo(128,104); g.lineTo(128,115); g.stroke();
    g.fillText(pad3(t?.headingDeg??0),104,34);
    g.fillText(String(Math.round((t?.iasKt??0)*1.852)),8,134);
    g.fillText(String(Math.round(t?.altFt??0)),178,134);
    tex.needsUpdate=true;
  };
  draw(); return {tex,draw};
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

  const skin = material('Skin', 0xffffff, 0.45, 0.38); skin.map = skinTexture('#8fa3b5','#6d8296','rgba(40,55,70,0.5)');
  const wing = material('Wing', 0xffffff, 0.42, 0.42); wing.map = skinTexture('#93a7ba','#71879c','rgba(40,55,70,0.55)');
  const fin = material('Fin', 0xffffff, 0.45, 0.38); fin.map = skinTexture('#7e93a8','#5f768c','rgba(35,50,65,0.55)');
  const dark = material('Engine', 0x1c2126, 0.72, 0.3);
  const glass = new THREE.MeshPhysicalMaterial({
    color: 0x3d6a86,
    metalness: 0.35,
    roughness: 0.12,
    transparent: true,
    opacity: 0.38,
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
      40,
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


  // --- Exterior detail: pilot visible through tinted canopy, frames,
  // intake lips, antennas, pylons, nav lights. All procedural. ---
  const pilotMat = material('PilotSuit', 0x4a5a44, 0.05, 0.85);
  const helmetMat = material('Helmet', 0xe8e4da, 0.25, 0.35);
  const torso = new THREE.Mesh(new THREE.CapsuleGeometry(0.19, 0.34, 4, 12), pilotMat);
  torso.name = 'PilotTorso'; torso.position.set(0, 0.62, -3.28); torso.rotation.x = 0.18; body.add(torso);
  const helmet = new THREE.Mesh(new THREE.SphereGeometry(0.155, 18, 14), helmetMat);
  helmet.name = 'PilotHelmet'; helmet.position.set(0, 0.98, -3.38); body.add(helmet);
  const visor = new THREE.Mesh(new THREE.SphereGeometry(0.145, 18, 12, -0.7, 1.4, 1.1, 0.9),
    material('Visor', 0x1a2c38, 0.7, 0.15));
  visor.name = 'PilotVisor'; visor.position.copy(helmet.position); body.add(visor);
  const helmetStripe = new THREE.Mesh(new THREE.TorusGeometry(0.157, 0.018, 8, 24), material('HelmetStripe', 0x24457e, 0.2, 0.5));
  helmetStripe.name='PilotHelmetStripe'; helmetStripe.position.copy(helmet.position); helmetStripe.rotation.y=Math.PI/2; body.add(helmetStripe);
  const mask = new THREE.Mesh(new THREE.ConeGeometry(0.085, 0.16, 12), material('OxygenMask', 0x2e3438, 0.1, 0.8));
  mask.name='PilotMask'; mask.position.set(0,0.9,-3.52); mask.rotation.x=-Math.PI/2.4; body.add(mask);
  for (const side of [-1,1] as const) {
    const arm = new THREE.Mesh(new THREE.CapsuleGeometry(0.065,0.34,4,10), pilotMat);
    arm.name='PilotArm'; arm.position.set(side*0.24,0.62,-3.42); arm.rotation.set(0.9,0,side*0.5); body.add(arm);
    const leg = new THREE.Mesh(new THREE.CapsuleGeometry(0.085,0.4,4,10), pilotMat);
    leg.name='PilotLeg'; leg.position.set(side*0.14,0.34,-3.55); leg.rotation.x=Math.PI/2.25; body.add(leg);
  }
  const seatBack = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.85, 0.16),
    material('Seat', 0x2c3138, 0.1, 0.85));
  seatBack.name = 'EjectionSeat'; seatBack.position.set(0, 0.62, -3.02); seatBack.rotation.x = 0.16; body.add(seatBack);
  const frameMat = material('CanopyFrameExt', 0x54626e, 0.5, 0.4);
  for (const [fz, fr] of [[-4.95, 0.30], [-4.15, 0.42], [-2.78, 0.36]] as const) {
    const arch = new THREE.Mesh(new THREE.TorusGeometry(fr, 0.028, 8, 24, Math.PI), frameMat);
    arch.name = 'CanopyArch'; arch.position.set(0, 0.56, fz); arch.scale.set(0.95, 1.25, 1); body.add(arch);
  }
  for (const side of [-1, 1] as const) {
    const lip = new THREE.Mesh(new THREE.TorusGeometry(0.4, 0.045, 10, 24), frameMat);
    lip.name = side < 0 ? 'IntakeLipL' : 'IntakeLipR';
    lip.scale.set(0.62, 1, 1); lip.position.set(side * 0.72, -0.1, -1.27); body.add(lip);
    const splitter = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.72, 0.5), frameMat);
    splitter.name = 'SplitterPlate'; splitter.position.set(side * 0.6, -0.1, -1.05); body.add(splitter);
    const pylon = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.34, 1.5), wing);
    pylon.name = 'WingPylon'; pylon.position.set(side * 2.2, -0.52, 3.3); body.add(pylon);
    const nav = new THREE.Mesh(new THREE.SphereGeometry(0.055, 10, 8),
      new THREE.MeshBasicMaterial({ color: side < 0 ? 0xff2a2a : 0x2aff66 }));
    nav.name = 'NavLight'; nav.position.set(side * halfSpan, -0.2, 3.85); body.add(nav);
    const aoa = new THREE.Mesh(new THREE.ConeGeometry(0.02, 0.22, 8), dark);
    aoa.name = 'AoaProbe'; aoa.rotation.z = side * Math.PI / 2;
    aoa.position.set(side * 0.42, 0.18, -5.6); body.add(aoa);
  }
  for (const [az, ah] of [[-1.4, 0.34], [0.9, 0.26], [3.2, 0.3]] as const) {
    const ant = new THREE.Mesh(new THREE.ConeGeometry(0.035, ah, 8), frameMat);
    ant.name = 'BladeAntenna'; ant.scale.z = 2.6; ant.position.set(0, 0.78, az); body.add(ant);
  }
  // Fin flash: blue-white-red stripes both sides.
  for (const side of [-1, 1] as const) {
    [0x24457e, 0xf2f4f6, 0xc0392b].forEach((col, i) => {
      const stripe = new THREE.Mesh(new THREE.PlaneGeometry(0.34, 1.15),
        material('FinFlash', col, 0.15, 0.55));
      stripe.name = 'FinFlash';
      stripe.position.set(side * 0.125, 2.05, 4.62 + i * 0.36);
      stripe.rotation.y = side * Math.PI / 2; stripe.rotation.z = 0.32;
      body.add(stripe);
    });
  }

  const cockpitCanopy = canopy.clone();
  cockpitCanopy.scale.multiplyScalar(0.985);
  cockpitCanopy.material = new THREE.MeshBasicMaterial({ color: 0x9fd4e8, transparent: true, opacity: 0.05, depthWrite: false, side: THREE.DoubleSide });
  cockpitCanopy.name = 'CockpitCanopyGlass';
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
  const screens = [0,1,2].map((k)=>makeScreen(k));
  const screenMats = screens.map((sc)=>new THREE.MeshBasicMaterial({ map: sc.tex }));
  const screenMat = screenMats[0]!;
  screenMat.name = 'CockpitScreen';
  const hud = makeHud();
  const hudMat = new THREE.MeshBasicMaterial({ map: hud.tex, transparent: true, opacity: 0.95, side: THREE.DoubleSide, depthWrite: false });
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
  addBox('CockpitScreenR', [0.24, 0.2, 0.02], [0.24, 0.62, -3.91], screenMats[1]!, 0.16);
  addBox('CockpitScreenC', [0.2, 0.24, 0.02], [0, 0.4, -3.9], screenMats[2]!, 0.16);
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
  addBox('CockpitConsoleL', [0.24, 0.2, 1.25], [-0.44, 0.56, -3.38], consoleMat);
  addBox('CockpitConsoleR', [0.24, 0.2, 1.25], [0.44, 0.56, -3.38], consoleMat);
  const throttleLever = addBox('CockpitThrottle', [0.09, 0.24, 0.3], [-0.44, 0.74, -3.6], material('ThrottleGrip',0xb03030,0.2,0.55), -0.35);
  for (const side of [-1,1] as const) for (let i=0;i<6;i++) {
    const btn = new THREE.Mesh(new THREE.CylinderGeometry(0.022,0.022,0.02,10),
      new THREE.MeshBasicMaterial({ color: i%3===0?0xffc44d:0x39d8b4 }));
    btn.name='ConsoleButton'; btn.position.set(side*0.44,0.67,-3.85+i*0.17); deck.add(btn);
  }
  const stick = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.035, 0.42, 10), panelMat);
  stick.name = 'CockpitStick';
  stick.position.set(0, 0.5, -3.48);
  stick.rotation.x = 0.22;
  deck.add(stick);
  const stickGrip = addBox('CockpitStickGrip', [0.09, 0.22, 0.12], [0, 0.74, -3.53], material('StickGrip',0x15181c,0.15,0.7), 0.22);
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
  const nozzleMat = material('Nozzle', 0x14181d, 0.85, 0.32);
  nozzleMat.emissive = new THREE.Color(0xff5a1a); nozzleMat.emissiveIntensity = 0;
  const nozzle = new THREE.Mesh(new THREE.CircleGeometry(0.38, 24), nozzleMat);
  nozzle.position.set(0, 0, 7.19);
  body.add(nozzle);
  const petalMat = material('NozzlePetals', 0x6a7076, 0.9, 0.28);
  for (let i = 0; i < 14; i++) {
    const a = (i / 14) * Math.PI * 2;
    const petal = new THREE.Mesh(new THREE.BoxGeometry(0.17, 0.03, 0.55), petalMat);
    petal.name = 'NozzlePetal';
    petal.position.set(Math.cos(a) * 0.45, Math.sin(a) * 0.45, 7.02);
    petal.rotation.z = a; petal.rotation.y = Math.cos(a) * 0.1;
    body.add(petal);
  }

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
        .mul(core ? 0.55 : 0.22)
        .mul(float(0.75).add(diamonds.mul(core ? 0.45 : 0.2)));
      const hot = core ? vec3(0.75, 0.88, 1) : vec3(1, 0.72, 0.38);
      const cool = core ? vec3(0.25, 0.45, 1) : vec3(1, 0.32, 0.08);
      return vec4(mix(hot, cool, t), alpha);
    })();
    return mat;
  };
  const flameGroup = new THREE.Group();
  flameGroup.name = 'AfterburnerFlame';
  const sheath = new THREE.Mesh(new THREE.ConeGeometry(0.34, 3.2, 24, 1, true), flameMaterial(false));
  sheath.rotation.x = Math.PI / 2;
  sheath.position.z = 1.6;
  const coreCone = new THREE.Mesh(new THREE.ConeGeometry(0.24, 3.2, 20, 1, true), flameMaterial(true));
  coreCone.rotation.x = Math.PI / 2;
  coreCone.position.z = 1.6;
  const flameLight = new THREE.PointLight(0xff8c3a, 0, 14, 2);
  flameLight.position.z = 0.8;
  flameGroup.add(sheath, coreCone, flameLight);
  flameGroup.position.set(0, 0, 7.05);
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
  let lastDraw = -1;
  const update = (telemetry?: CockpitTelemetry, dt = 0, elapsed = 0) => {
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
    throttleLever.rotation.x = -0.55 + (telemetry?.throttle ?? 0) * 0.75;
    throttleLever.position.z = -3.72 + (telemetry?.throttle ?? 0) * 0.28;
    const stickPitch = 0.22 + THREE.MathUtils.clamp((telemetry?.pitchDeg ?? 0) / 40, -0.4, 0.4);
    const stickRoll = THREE.MathUtils.clamp(-(telemetry?.rollDeg ?? 0) / 90, -0.45, 0.45);
    stick.rotation.set(stickPitch, 0, stickRoll);
    stickGrip.rotation.set(stickPitch, 0, stickRoll);
    stickGrip.position.set(Math.sin(stickRoll) * -0.28, 0.74, -3.53 - Math.sin(stickPitch - 0.22) * 0.28);
    if (cockpit && telemetry && elapsed - lastDraw > 0.25) {
      lastDraw = elapsed;
      for (const sc of screens) sc.draw(telemetry);
      hud.draw(telemetry);
    }
    nozzleMat.emissiveIntensity = reheat * 1.6;
  };
  update();
  return { root, exterior: body, rig, update };
}
