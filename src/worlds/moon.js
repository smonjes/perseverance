import * as THREE from 'three';
import { createRocks } from '../rocks.js';
import { createTracks } from '../tracks.js';
import { smoothstep } from '../utils.js';
import {
  CORE_HALF,
  createMoonGround,
  findMoonStart,
  moonHeight,
  moonNormal,
  moonSurfaceColor,
  sample,
  skyDirection,
} from '../moon/terrain.js';
import { createMoonSky, createMoonEnvironment } from '../moon/sky.js';

// Sol de la mañana, a 16° sobre el horizonte del este, como en la primera caminata del Apolo 17.
const SUN_DIR = skyDirection(97, 16);
// La Tierra queda fija en el cielo lunar: al oeste-suroeste y alta (44°, dentro del rango que
// permite la libración en este sitio).
const EARTH_DIR = skyDirection(239, 44);

// Mapa 2 · La Luna, valle Taurus-Littrow.
export function createMoonWorld({ renderer }) {
  const scene = new THREE.Scene();
  const start = findMoonStart();

  scene.add(createMoonGround());

  const rocks = createRocks({
    seed: 17,
    center: start,
    count: 2400,
    height: moonHeight,
    // Rocas sobre todo en los bordes de los cráteres frescos que llegaron a romper la roca de abajo.
    probability: () => 0.02 + 0.6 * sample.rim,
    size: (rand, r) => {
      const big = rand() < 0.03;
      return (big ? 0.8 + rand() * 1.6 : 0.07 + Math.pow(rand(), 3) * 0.55) * (1 + smoothstep(80, 400, r));
    },
    // Unos bloques grandes cerca del punto de partida.
    extras: (rand, add) => {
      add(start.x - 9, start.z + 21, 1.9);
      add(start.x + 12, start.z + 30, 1.2);
      add(start.x - 4, start.z + 37, 0.9);
    },
    clearings: [{ x: start.x, z: start.z, r: 5 }],
    palette: [0x8f8a83, 0x7e7973, 0x9b968f, 0x726e69, 0xa7a29b, 0x67635f],
    dustTint: [0.18, 0.17, 0.15],
    flatShading: true,
    coreHalf: CORE_HALF,
  });
  scene.add(rocks.group);

  // Sin cielo que ilumine: las sombras son casi negras. Lo poco que las aclara es la luz que rebota
  // en el suelo iluminado (llega de costado y de abajo).
  scene.add(new THREE.HemisphereLight(0x2a2c33, 0x8a857f, 0.8));

  const sky = createMoonSky({ sunDir: SUN_DIR, earthDir: EARTH_DIR });
  sky.resize(renderer);
  scene.add(sky.group);

  const tracks = createTracks({ name: 'luna', height: moonHeight, normal: moonNormal, color: moonSurfaceColor, relief: 0.45 });
  scene.add(tracks.group);

  // Toma de la bienvenida: cámara baja al noreste del rover, mirando al oeste-suroeste y hacia
  // arriba con un lente más abierto, para que entren el rover, la Montaña del Oso y la Tierra.
  const INTRO_BEARING = 232;
  const introBase = { x: start.x + 7.07, z: start.z - 7.07 };

  return {
    id: 'luna',
    scene,
    start,
    rocks,
    tracks,
    height: moonHeight,
    ground: (x, z) => Math.max(moonHeight(x, z), rocks.field.bump(x, z)),
    // Sin atmósfera las sombras son nítidas (el Sol es casi un punto); el resplandor queda solo
    // para el Sol: el rover blanco al sol no debe "brillar".
    sun: { direction: SUN_DIR, color: 0xfff4e6, intensity: 9, shadowRadius: 1.5 },
    envMap: createMoonEnvironment(renderer),
    exposure: 1.0,
    bloom: { strength: 0.25, radius: 0.4, threshold: 2.2 },
    limit: CORE_HALF - 10,
    introFov: 62,

    introCamera(cam, t) {
      const s = t * 0.05;
      const x = introBase.x + Math.sin(s) * 0.8;
      const z = introBase.z + Math.sin(s * 0.7) * 0.5;
      cam.position.set(x, moonHeight(x, z) + 1.4, z);
      cam.rotation.set(
        THREE.MathUtils.degToRad(17 + Math.sin(s * 0.6) * 0.6),
        THREE.MathUtils.degToRad(-INTRO_BEARING),
        0,
        'YXZ',
      );
      cam.updateMatrixWorld();
    },

    update(cam) {
      sky.group.position.copy(cam.position);
    },

    resize(r) {
      sky.resize(r);
    },
  };
}
