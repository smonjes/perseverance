import * as THREE from 'three';
import './style.css';
import { SUN_DIR, createSky, createEnvironmentMap } from './atmosphere.js';
import { createTerrain, findCameraSpot, terrainHeight } from './terrain.js';
import { createRocks } from './rocks.js';
import { createMoons } from './moons.js';
import { createDust } from './dust.js';
import { createPost } from './post.js';
import { loadRover } from './rover.js';
import { createTracks } from './tracks.js';
import { ChaseCamera } from './chase.js';
import { createInput } from './input.js';
import { createMenu } from './menu.js';

// ─────────────────── Bienvenida y menú: lo primero que aparece ───────────────────

const menu = createMenu({ onStart: (map) => startSimulation(map) });

// Deja que el navegador muestre la bienvenida antes de generar el paisaje (tarda alrededor de 1 s).
await new Promise((resolve) => requestAnimationFrame(() => setTimeout(resolve, 0)));

// ─────────────────────────── Render y escena ───────────────────────────

const renderer = new THREE.WebGLRenderer({ antialias: false, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping; // lo aplica el OutputPass, al final
renderer.toneMappingExposure = 1.0;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFShadowMap; // suavizado con shadow.radius
renderer.shadowMap.autoUpdate = false; // se recalculan solo cuando algo se mueve
document.body.prepend(renderer.domElement);

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(45, window.innerWidth / window.innerHeight, 0.3, 20000);
const hudStatus = document.getElementById('hud-status');

// ─────────────────────────────── Paisaje ───────────────────────────────

const spot = findCameraSpot();
// El rover arranca sobre la ladera iluminada, a la derecha de la cresta, mirando hacia el sol.
const START = { x: spot.x + 3.5, z: spot.z - 8, heading: Math.PI };

scene.add(createTerrain());
const rocks = createRocks(spot, [{ x: START.x, z: START.z, r: 5 }]);
scene.add(rocks.group);

// Altura del suelo para las ruedas: el terreno, o una roca chica si la están pisando.
const ground = (x, z) => Math.max(terrainHeight(x, z), rocks.field.bump(x, z));

// ─────────────────────────────── Luces ───────────────────────────────

// Sombras en un recuadro de 320 × 140 m (visto desde el sol) que acompaña al rover.
const SHADOW_HALF = { x: 160, y: 70 };
const sun = new THREE.DirectionalLight(0xffb47c, 4.4);
sun.castShadow = true;
sun.shadow.mapSize.set(4096, 4096);
Object.assign(sun.shadow.camera, {
  left: -SHADOW_HALF.x,
  right: SHADOW_HALF.x,
  top: SHADOW_HALF.y,
  bottom: -SHADOW_HALF.y,
  near: 50,
  far: 1300,
});
sun.shadow.camera.updateProjectionMatrix();
sun.shadow.bias = -0.0002;
sun.shadow.normalBias = 0.06;
sun.shadow.radius = 4;
scene.add(sun, sun.target);

// Ejes de la cámara de sombras: el recuadro se mueve de a un texel para que los bordes no tiemblen.
const LIGHT_X = new THREE.Vector3().crossVectors(new THREE.Vector3(0, 1, 0), SUN_DIR).normalize();
const LIGHT_Y = new THREE.Vector3().crossVectors(SUN_DIR, LIGHT_X).normalize();
const TEXEL = { x: (2 * SHADOW_HALF.x) / 4096, y: (2 * SHADOW_HALF.y) / 4096 };
const shadowCenter = new THREE.Vector3();

function focusShadows(x, z, heading) {
  const fx = x + Math.sin(heading) * 55;
  const fz = z + Math.cos(heading) * 55;
  const c = new THREE.Vector3(fx, terrainHeight(fx, fz), fz);
  const cx = Math.round(c.dot(LIGHT_X) / TEXEL.x) * TEXEL.x;
  const cy = Math.round(c.dot(LIGHT_Y) / TEXEL.y) * TEXEL.y;
  shadowCenter.copy(LIGHT_X).multiplyScalar(cx).addScaledVector(LIGHT_Y, cy).addScaledVector(SUN_DIR, c.dot(SUN_DIR));
  sun.target.position.copy(shadowCenter);
  sun.position.copy(shadowCenter).addScaledVector(SUN_DIR, 700);
  sun.target.updateMatrixWorld();
  sun.updateMatrixWorld();
  renderer.shadowMap.needsUpdate = true;
}
focusShadows(spot.x, spot.z, Math.PI);

scene.add(new THREE.HemisphereLight(0xe0a878, 0x6e3c22, 1.5));

// ─────────────────────── Cielo, lunas y polvo ───────────────────────

const sky = createSky();
scene.add(sky);
const moons = createMoons();
scene.add(moons);

const dust = createDust();
dust.resize(renderer, camera);
scene.add(dust.points);

const post = createPost(renderer, scene, camera);

// ─────────────────────── Rover, huellas y cámara ───────────────────────

const tracks = createTracks();
scene.add(tracks.group);
const input = createInput();
const chase = new ChaseCamera(camera, renderer.domElement);

// Detrás de la bienvenida y el menú: la toma de la cresta, con una deriva muy lenta que no se
// acerca al rover (queda a 11-13 m, entero en cuadro). Mira un poco hacia abajo: deja el cielo
// libre para el título y muestra al rover esperando.
function introCamera(t) {
  const s = t * 0.045;
  const x = spot.x + Math.sin(s) * 1.5;
  const z = spot.z + 5 - (1 - Math.cos(s * 0.7));
  camera.position.set(x, Math.max(spot.h, terrainHeight(x, z)) + 2.2, z);
  camera.rotation.set(THREE.MathUtils.degToRad(-3), 0, 0, 'YXZ');
  camera.updateMatrixWorld();
}

let rover = null;
let mode = 'intro'; // 'intro': bienvenida y menú · 'drive': manejando el rover
const STEP_MS = 1000 / 120; // la física corre a 120 pasos por segundo, sin importar los cuadros
let simClock = 0;

// Botón «Iniciar simulación con rover».
function startSimulation(map) {
  // Por ahora hay un solo mapa (Marte), que es la escena que ya está armada.
  mode = 'drive';
  input.setEnabled(true);
  chase.beginTransition();
  simClock = performance.now();
  console.info(`[Perseverance] Simulación iniciada en el mapa ${map.number}: ${map.name} (${map.place}).`);
}

loadRover('/models/perseverance.glb', createEnvironmentMap(renderer))
  .then((loaded) => {
    rover = loaded;
    rover.place(START.x, START.z, START.heading, ground);
    scene.add(rover.object);
    focusShadows(rover.x, rover.z, rover.heading);

    const { x, y, z } = rover.size;
    console.info(
      `[Perseverance] Modelo oficial de la NASA a escala real: ${x.toFixed(2)} m de ancho × ` +
        `${z.toFixed(2)} m de largo × ${y.toFixed(2)} m de alto (con el mástil desplegado).`,
    );
    console.log(
      `[Perseverance] Piezas del rover que son cámaras (${rover.cameraParts.length}):\n` +
        rover.cameraParts.map((part) => `  • ${part.name} — ${part.description}`).join('\n'),
    );
    // Para usar después: las piezas-cámara quedan a mano desde la consola.
    window.__perseverance = { rover, tracks, cameras: rover.cameraParts };
    menu.setReady();
  })
  .catch((error) => {
    menu.setStatus('No se pudo cargar el rover');
    console.error('[Perseverance] No se pudo cargar el rover:', error);
  });

window.addEventListener('resize', () => {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
  post.resize();
  dust.resize(renderer, camera);
});

// ─────────────────────────────── Bucle ───────────────────────────────

const start = performance.now();
let last = start;
let readyFrames = 0;
let firstFrame = true;

renderer.setAnimationLoop(() => {
  const now = performance.now();
  const dt = Math.min((now - last) / 1000, 0.25);
  last = now;
  const t = (now - start) / 1000;

  if (mode === 'drive' && rover) {
    if (now - simClock > 2000) simClock = now - 2000; // si la pestaña estuvo en pausa
    let moved = false;
    while (simClock + STEP_MS <= now) {
      simClock += STEP_MS;
      rover.step(STEP_MS / 1000, input.at(simClock), rocks.field, ground);
      tracks.update(rover);
      moved = moved || rover.moving;
    }
    rover.updateObject();
    tracks.flush();
    chase.update(dt, rover);
    if (moved) focusShadows(rover.x, rover.z, rover.heading);
    hudStatus.textContent = rover.atLimit ? 'Llegaste al borde de la zona explorable' : '';
  } else {
    introCamera(t);
  }

  sky.position.copy(camera.position);
  moons.position.copy(camera.position);
  dust.update(t, camera);
  post.update(t);
  post.composer.render();

  if (firstFrame) {
    renderer.domElement.classList.add('ready'); // el paisaje aparece detrás del título
    firstFrame = false;
  }
  if (rover && ++readyFrames === 3) window.__sceneReady = true;
});
