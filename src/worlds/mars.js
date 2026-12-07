import * as THREE from 'three';
import { SUN_DIR, createSky, createEnvironmentMap, patchAtmosphere } from '../atmosphere.js';
import { CORE_HALF, createTerrain, findCameraSpot, sample, surfaceColor, terrainHeight, terrainNormal } from '../terrain.js';
import { createRocks } from '../rocks.js';
import { createMoons } from '../moons.js';
import { createDust } from '../dust.js';
import { createTracks } from '../tracks.js';
import { smoothstep } from '../utils.js';

// Mapa 1 · Marte, cráter Jezero: dunas al atardecer, cielo caramelo con polvo, Fobos y Deimos.
export function createMarsWorld({ renderer, camera }) {
  const scene = new THREE.Scene();
  const spot = findCameraSpot();
  // El rover arranca sobre la ladera iluminada, a la derecha de la cresta, mirando hacia el sol.
  const start = { x: spot.x + 3.5, z: spot.z - 8, heading: Math.PI };

  scene.add(createTerrain());

  const rocks = createRocks({
    seed: 7,
    center: spot,
    height: terrainHeight,
    // Sobre todo en la llanura rocosa y en los valles entre dunas; casi nada en las laderas.
    probability: () => {
      const rocky = 1 - sample.mask + sample.mask * 0.5 * (1 - smoothstep(0.05, 0.35, sample.dune));
      return 0.012 + 0.988 * rocky;
    },
    // Las lejanas son algo más grandes para que se sigan leyendo a la distancia.
    size: (rand, r) => {
      const big = rand() < 0.02;
      return (big ? 0.9 + rand() * 1.4 : 0.08 + Math.pow(rand(), 3) * 0.7) * (1 + smoothstep(80, 400, r));
    },
    extras: (rand, add) => {
      // Afloramiento sobre la ladera iluminada: rocas que asoman de la arena y proyectan sombras
      // largas y suaves sobre ella (el sol bajo las estira hacia la cámara).
      const OUTCROP = { dx: 4, dz: -48, spread: 8 };
      for (let n = 0; n < 46; n++) {
        const a = rand() * Math.PI * 2;
        const rr = OUTCROP.spread * Math.sqrt(rand());
        const size = n < 3 ? 1.3 + rand() * 0.9 : 0.12 + Math.pow(rand(), 2.2) * 0.9;
        add(spot.x + OUTCROP.dx + Math.cos(a) * rr * 1.4, spot.z + OUTCROP.dz + Math.sin(a) * rr, size);
      }
      // Rocas protagonistas en primer plano, también sobre la ladera iluminada.
      for (const [dx, dz, size] of [
        [6, -20, 0.8],
        [9.5, -27, 0.5],
        [3.5, -33, 0.35],
      ]) {
        add(spot.x + dx, spot.z + dz, size);
      }
    },
    clearings: [{ x: start.x, z: start.z, r: 5 }],
    // Basalto oscuro con polvo rojizo: tonos variados para que no se vean todas iguales.
    palette: [0x7a4c36, 0x8a5a40, 0x6a4230, 0x96644a, 0x7f5139, 0x5f4034],
    dustTint: [0.6, 0.28, -0.05],
    patchMaterial: patchAtmosphere,
    coreHalf: CORE_HALF,
  });
  scene.add(rocks.group);

  scene.add(new THREE.HemisphereLight(0xe0a878, 0x6e3c22, 1.5));

  const sky = createSky();
  scene.add(sky);
  const moons = createMoons();
  scene.add(moons);
  const dust = createDust();
  dust.resize(renderer, camera);
  scene.add(dust.points);

  const tracks = createTracks({
    name: 'marte',
    height: terrainHeight,
    normal: terrainNormal,
    color: surfaceColor,
    patchMaterial: patchAtmosphere,
  });
  scene.add(tracks.group);

  return {
    id: 'marte',
    scene,
    start,
    rocks,
    tracks,
    height: terrainHeight,
    // Altura bajo las ruedas: el terreno, o una roca chica si la están pisando.
    ground: (x, z) => Math.max(terrainHeight(x, z), rocks.field.bump(x, z)),
    sun: { direction: SUN_DIR, color: 0xffb47c, intensity: 4.4, shadowRadius: 4 },
    envMap: createEnvironmentMap(renderer),
    exposure: 1.0,
    bloom: { strength: 0.22, radius: 0.35, threshold: 1.1 },
    limit: CORE_HALF - 10,
    introFov: 45,

    // Detrás de la bienvenida y el menú: la toma de la cresta, con una deriva muy lenta que no se
    // acerca al rover (queda a 11-13 m, entero en cuadro). Mira un poco hacia abajo: deja el cielo
    // libre para el título y muestra al rover esperando.
    introCamera(cam, t) {
      const s = t * 0.045;
      const x = spot.x + Math.sin(s) * 1.5;
      const z = spot.z + 5 - (1 - Math.cos(s * 0.7));
      cam.position.set(x, Math.max(spot.h, terrainHeight(x, z)) + 2.2, z);
      cam.rotation.set(THREE.MathUtils.degToRad(-3), 0, 0, 'YXZ');
      cam.updateMatrixWorld();
    },

    update(cam, t) {
      sky.position.copy(cam.position);
      moons.position.copy(cam.position);
      dust.update(t, cam);
    },

    resize(r, cam) {
      dust.resize(r, cam);
    },
  };
}
