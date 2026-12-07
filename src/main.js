import * as THREE from 'three';
import './style.css';
import { createPost } from './post.js';
import { createSun } from './sun.js';
import { loadRover } from './rover.js';
import { ChaseCamera } from './chase.js';
import { createInput } from './input.js';
import { createMenu } from './menu.js';
import { MAPS } from './maps.js';
import { createMarsWorld } from './worlds/mars.js';
import { createMoonWorld } from './worlds/moon.js';

// Cada mapa es un "mundo" con su escena, su suelo, su cielo y su luz.
const WORLD_BUILDERS = { marte: createMarsWorld, luna: createMoonWorld };

// ─────────────────── Bienvenida y menú: lo primero que aparece ───────────────────

const menu = createMenu({
  onSelect: (map) => selectMap(map),
  onStart: (map) => startSimulation(map),
});

const nextPaint = () => new Promise((resolve) => requestAnimationFrame(() => setTimeout(resolve, 0)));
// Deja que el navegador muestre la bienvenida antes de generar el paisaje (tarda alrededor de 1 s).
await nextPaint();

// ─────────────────────────── Render ───────────────────────────

const renderer = new THREE.WebGLRenderer({ antialias: false, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping; // lo aplica el OutputPass, al final
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFShadowMap; // suavizado con shadow.radius
renderer.shadowMap.autoUpdate = false; // se recalculan solo cuando algo se mueve
document.body.prepend(renderer.domElement);

const camera = new THREE.PerspectiveCamera(45, window.innerWidth / window.innerHeight, 0.3, 20000);
const hudStatus = document.getElementById('hud-status');
const sun = createSun(renderer);
const post = createPost(renderer, new THREE.Scene(), camera);
const input = createInput();
const chase = new ChaseCamera(camera, renderer.domElement);

// ─────────────────────────── Mundos ───────────────────────────

const worlds = {};
let world = null;
let rover = null;
let mode = 'intro'; // 'intro': bienvenida y menú · 'drive': manejando el rover

// Los mundos se arman la primera vez que se necesitan (Marte al abrir, la Luna al elegirla).
const getWorld = (id) => (worlds[id] ??= WORLD_BUILDERS[id]({ renderer, camera }));

function placeRover() {
  world.scene.add(rover.object);
  rover.limit = world.limit;
  rover.setEnvironment(world.envMap);
  rover.place(world.start.x, world.start.z, world.start.heading, world.ground);
  sun.focus(rover.x, rover.z, rover.heading, world.height);
}

function activate(id) {
  const next = getWorld(id);
  if (next === world) return;
  world = next;
  world.scene.add(sun.light, sun.light.target);
  sun.configure(world.sun);
  post.setScene(world.scene);
  post.setBloom(world.bloom);
  renderer.toneMappingExposure = world.exposure;
  camera.fov = world.introFov;
  camera.updateProjectionMatrix();
  if (rover) placeRover();
  else sun.focus(world.start.x, world.start.z, world.start.heading, world.height);
}

// Se eligió otro mapa en el menú: el fondo pasa a mostrarlo (armándolo si hace falta).
let selection = 0;
async function selectMap(map) {
  const token = ++selection;
  if (!worlds[map.id]) {
    menu.setStatus(`Preparando el mapa ${map.number}…`);
    await nextPaint();
    if (token !== selection) return; // ya eligieron otro
  }
  activate(map.id);
  menu.setStatus('');
}

let simClock = 0;
const STEP_MS = 1000 / 120; // la física corre a 120 pasos por segundo, sin importar los cuadros

// Botón «Iniciar simulación con rover».
function startSimulation(map) {
  activate(map.id);
  mode = 'drive';
  input.setEnabled(true);
  chase.beginTransition();
  simClock = performance.now();
  console.info(`[Perseverance] Simulación iniciada en el mapa ${map.number}: ${map.name} (${map.place}).`);
}

activate(MAPS[0].id);

loadRover('/models/perseverance.glb', world.envMap)
  .then((loaded) => {
    rover = loaded;
    placeRover();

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
    window.__perseverance = {
      rover,
      cameras: rover.cameraParts,
      get tracks() {
        return world.tracks;
      },
      get map() {
        return world.id;
      },
    };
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
  for (const built of Object.values(worlds)) built.resize?.(renderer, camera);
});

// ─────────────────────────────── Bucle ───────────────────────────────

const start = performance.now();
let last = start;
let readyFrames = 0;
let renderedMap = null;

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
      rover.step(STEP_MS / 1000, input.at(simClock), world.rocks.field, world.ground);
      world.tracks.update(rover);
      moved = moved || rover.moving;
    }
    rover.updateObject();
    world.tracks.flush();
    chase.update(dt, rover, world.height);
    if (moved) sun.focus(rover.x, rover.z, rover.heading, world.height);
    hudStatus.textContent = rover.atLimit ? 'Llegaste al borde de la zona explorable' : '';
  } else {
    world.introCamera(camera, t);
  }

  world.update(camera, t);
  post.update(t);
  post.composer.render();

  if (renderedMap !== world.id) {
    renderedMap = world.id;
    document.body.dataset.map = world.id; // el mapa que se ve (lo usa npm run check)
    renderer.domElement.classList.add('ready'); // el paisaje aparece detrás del título
  }
  if (rover && ++readyFrames === 3) window.__sceneReady = true;
});
