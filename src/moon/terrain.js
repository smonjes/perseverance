import * as THREE from 'three';
import { fbm2, noise2, smoothstep, clamp01, lin } from '../utils.js';
import { buildGroundGeometry, groundDetailGLSL } from '../ground.js';

// Mapa 2 · La Luna: valle Taurus-Littrow (20,19° N · 30,77° E), donde alunizó el Apolo 17 en
// diciembre de 1972. Un valle de ~7 km de ancho entre macizos de más de 2 km de alto.
// El origen es el sitio de alunizaje. Ejes: -Z = norte, +X = este (como un plano con el norte arriba).

export const CORE_HALF = 128;
const CORE_STEP = 0.5;
const TERRAIN_LIMIT = 9500;
const MOON_RADIUS = 1737400;

// Dirección en el cielo a partir del rumbo (0 = norte, 90 = este) y la elevación, en grados.
export function skyDirection(bearing, elevation, target = new THREE.Vector3()) {
  const b = THREE.MathUtils.degToRad(bearing);
  const e = THREE.MathUtils.degToRad(elevation);
  return target.set(Math.sin(b) * Math.cos(e), Math.sin(e), -Math.cos(b) * Math.cos(e));
}

// Punto del mapa a partir del rumbo y la distancia desde el sitio de alunizaje.
function place(bearing, distance) {
  const b = THREE.MathUtils.degToRad(bearing);
  return { x: Math.sin(b) * distance, z: -Math.cos(b) * distance };
}

// Macizos que rodean el valle: rumbo y distancia de su centro, orientación de la cresta y medidas (m).
// Las montañas lunares son redondeadas: los impactos las fueron gastando durante miles de millones de años.
const MASSIFS = [
  { name: 'Macizo Sur', bearing: 205, distance: 7200, axis: 110, half: 5200, width: 2700, height: 2300 },
  { name: 'Macizo Norte', bearing: 345, distance: 6600, axis: 70, half: 4800, width: 2500, height: 2000 },
  { name: 'Colinas Esculpidas', bearing: 72, distance: 7600, axis: 165, half: 3800, width: 2400, height: 1150, lumpy: true },
  { name: 'Montaña Familia', bearing: 138, distance: 7800, axis: 45, half: 1800, width: 1900, height: 1450 },
  { name: 'Montaña del Oso', bearing: 232, distance: 4700, axis: 120, half: 1000, width: 1000, height: 850 },
].map((m, i) => {
  const c = place(m.bearing, m.distance);
  const a = THREE.MathUtils.degToRad(m.axis);
  return { ...m, cx: c.x, cz: c.z, ax: Math.sin(a), az: -Math.cos(a), seed: 1.7 + i * 2.3 };
});

function massifs(x, z) {
  let h = 0;
  for (const m of MASSIFS) {
    const dx = x - m.cx;
    const dz = z - m.cz;
    const along = dx * m.ax + dz * m.az;
    const across = dz * m.ax - dx * m.az;
    const over = Math.max(0, Math.abs(along) - m.half);
    const d2 = (over * over + across * across) / (m.width * m.width);
    if (d2 > 9) continue;
    // Volumen irregular, y encima espolones y quebradas de unos cientos de metros.
    let k = Math.exp(-d2) * (0.8 + 0.4 * (0.5 + 0.5 * fbm2(x * 0.0004 + m.seed, z * 0.0004, 2, m.seed)));
    if (m.lumpy) k *= 0.65 + 0.7 * Math.abs(noise2(x * 0.0012, z * 0.0012, m.seed + 4));
    k *= 1 + 0.045 * fbm2(x * 0.0026, z * 0.0026, 3, m.seed + 9);
    h += m.height * k;
  }
  return h;
}

// "Manto claro": la avalancha de material claro que bajó del Macizo Sur hacia el valle.
const MANTLE = (() => {
  const c = place(200, 2600);
  const a = THREE.MathUtils.degToRad(20);
  return { cx: c.x, cz: c.z, ax: Math.sin(a), az: -Math.cos(a) };
})();

function lightMantle(x, z) {
  const dx = x - MANTLE.cx;
  const dz = z - MANTLE.cz;
  const u = (dx * MANTLE.ax + dz * MANTLE.az) / 1800;
  const v = (dz * MANTLE.ax - dx * MANTLE.az) / 900;
  return 1 - smoothstep(0.6, 1, Math.hypot(u, v) + 0.15 * noise2(x * 0.002, z * 0.002, 4.4));
}

// ─────────────────────────────── Cráteres ───────────────────────────────
// Cinco escalas, de cráteres de 700 m a hoyos de 1 m. Cada celda de la grilla puede tener un cráter
// (posición, tamaño y antigüedad salen de un hash de la celda): siempre los mismos, sin guardarlos.

const CRATER_LEVELS = [
  { cell: 900, rMin: 110, rMax: 340, chance: 0.45, seed: 10, fadeFrom: 7000, fadeTo: 9000 },
  { cell: 220, rMin: 22, rMax: 82, chance: 0.55, seed: 20, fadeFrom: 2600, fadeTo: 4600 },
  { cell: 60, rMin: 6, rMax: 22, chance: 0.62, seed: 30, fadeFrom: 700, fadeTo: 1400 },
  { cell: 16, rMin: 1.5, rMax: 6, chance: 0.68, seed: 40, fadeFrom: 170, fadeTo: 330 },
  { cell: 5, rMin: 0.5, rMax: 1.9, chance: 0.5, seed: 50, core: true }, // solo donde pisa el rover
];

function hash2(i, j, seed) {
  let h = Math.imul(i, 0x27d4eb2d) ^ Math.imul(j, 0x165667b1) ^ Math.imul(seed, 0x9e3779b9);
  h = Math.imul(h ^ (h >>> 15), 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

function smin(a, b, k) {
  const h = clamp01(0.5 + (0.5 * (b - a)) / k);
  return b + (a - b) * h - k * h * (1 - h);
}
const smax = (a, b, k) => -smin(-a, -b, k);

// Perfil de un cráter (u = distancia / radio): cuenco, borde levantado y caída suave del borde.
function craterShape(u, floor, k) {
  const cavity = u * u - 1;
  const rimX = Math.min(u - 1.7, 0);
  return smin(smax(cavity, floor, k), 0.42 * rimX * rimX, k);
}

// Datos del último punto evaluado por moonHeight (para colores y rocas).
export const sample = { ejecta: 0, rim: 0, highland: 0, mantle: 0 };

function craters(x, z, r, square) {
  let h = 0;
  let ejecta = 0;
  let rim = 0;
  for (const L of CRATER_LEVELS) {
    const fade = L.core ? 1 - smoothstep(110, 126, square) : 1 - smoothstep(L.fadeFrom, L.fadeTo, r);
    if (fade <= 0) continue;
    const ci = Math.floor(x / L.cell);
    const cj = Math.floor(z / L.cell);
    for (let i = ci - 1; i <= ci + 1; i++) {
      for (let j = cj - 1; j <= cj + 1; j++) {
        if (hash2(i, j, L.seed) > L.chance) continue;
        const R = L.rMin * Math.pow(L.rMax / L.rMin, Math.pow(hash2(i, j, L.seed + 3), 1.6));
        const dx = x - (i + hash2(i, j, L.seed + 1)) * L.cell;
        const dz = z - (j + hash2(i, j, L.seed + 2)) * L.cell;
        const d2 = dx * dx + dz * dz;
        if (d2 >= 6.76 * R * R) continue; // más allá de 2,6 radios no influye
        const u = Math.sqrt(d2) / R;
        const fresh = 0.25 + 0.75 * hash2(i, j, L.seed + 4); // los viejos están más gastados
        if (u < 1.75) h += craterShape(u, -0.72 - 0.25 * fresh, 0.18 + 0.4 * (1 - fresh)) * R * 0.45 * fresh * fade;
        // Eyecta clara alrededor de los cráteres frescos; rocas sobre el borde de los que rompieron la roca.
        ejecta = Math.max(ejecta, fresh * fresh * fresh * (1 - smoothstep(1, 2.6, u)) * fade);
        rim = Math.max(rim, fresh * smoothstep(4, 20, R) * (1 - smoothstep(0.12, 0.55, Math.abs(u - 1.05))) * fade);
      }
    }
  }
  sample.ejecta = ejecta;
  sample.rim = rim;
  return h;
}

// ─────────────────────────────── Altura ───────────────────────────────

export function moonHeight(x, z) {
  const r = Math.hypot(x, z);
  const square = Math.max(Math.abs(x), Math.abs(z));
  const mountains = massifs(x, z);
  let h = mountains;
  // Ondulaciones suaves del fondo del valle.
  h += 4 * fbm2(x * 0.0011, z * 0.0011, 3, 2.2);
  // Escarpe Lee-Lincoln, al oeste: una falla que dejó el lado oeste ~75 m más alto.
  h += 75 * (1 - smoothstep(-3800, -3350, x + 260 * noise2(z * 0.0004, 0.5, 12.7)));
  // En las laderas de los macizos los cráteres casi no se conservan (el material se desliza).
  h += craters(x, z, r, square) * (1 - 0.85 * smoothstep(150, 900, mountains));
  // Regolito irregular bajo las ruedas.
  const core = 1 - smoothstep(110, 126, square);
  if (core > 0) h += 0.05 * fbm2(x * 0.7, z * 0.7, 2, 9.4) * core;
  // Curvatura: la Luna es chica y el horizonte está a ~2,5 km; lo lejano se esconde detrás.
  h -= (x * x + z * z) / (2 * MOON_RADIUS);
  sample.highland = smoothstep(120, 700, mountains);
  sample.mantle = lightMantle(x, z);
  return h;
}

export function moonNormal(x, z, target = new THREE.Vector3(), e = 0.25) {
  const dx = moonHeight(x + e, z) - moonHeight(x - e, z);
  const dz = moonHeight(x, z + e) - moonHeight(x, z - e);
  return target.set(-dx, 2 * e, -dz).normalize();
}

// ───────────────────────────── Color de la superficie ─────────────────────────────

const MARE_DARK = lin(0x66625d); // basalto del fondo del valle
const MARE = lin(0x7d7872);
const HIGHLAND = lin(0x9d988f); // tierras altas de los macizos: más claras
const MANTLE_COLOR = lin(0xa29c93);
const EJECTA = lin(0xb6b0a6); // regolito fresco que sacó un impacto reciente

// Albedo del suelo en (x, z). Usa `sample`: llamar justo después de moonHeight(x, z).
export function moonSurfaceColor(x, z, target) {
  const fine = 0.5 + 0.5 * noise2(x * 0.03, z * 0.03, 21.7);
  const broad = 0.5 + 0.5 * noise2(x * 0.0016, z * 0.0016, 33.3);
  target.copy(MARE_DARK).lerp(MARE, 0.3 + 0.45 * broad + 0.25 * fine);
  target.lerp(MANTLE_COLOR, 0.7 * sample.mantle);
  target.lerp(HIGHLAND, sample.highland);
  return target.lerp(EJECTA, 0.65 * sample.ejecta);
}

// Punto de partida: el lugar más llano cerca del sitio de alunizaje, mirando al sur (al Macizo Sur).
export function findMoonStart() {
  const n = new THREE.Vector3();
  let best = { x: 0, z: 0, score: Infinity };
  for (let i = -8; i <= 8; i++) {
    for (let j = -8; j <= 8; j++) {
      const x = i * 2.5;
      const z = j * 2.5;
      moonNormal(x, z, n, 1.6);
      const score = Math.sqrt(1 - n.y * n.y) + 0.004 * Math.hypot(x, z);
      if (score < best.score) best = { x, z, score };
    }
  }
  return { x: best.x, z: best.z, heading: 0 };
}

// ─────────────────────────────── Malla ───────────────────────────────

export function createMoonGround() {
  const geometry = buildGroundGeometry({
    coreHalf: CORE_HALF,
    coreStep: CORE_STEP,
    limit: TERRAIN_LIMIT,
    vertex(x, z, out) {
      const h = moonHeight(x, z);
      moonSurfaceColor(x, z, out.color);
      return h;
    },
  });

  const material = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1, metalness: 0 });
  material.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vGroundWorld;')
      .replace('#include <fog_vertex>', '#include <fog_vertex>\nvGroundWorld = ( modelMatrix * vec4( transformed, 1.0 ) ).xyz;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\nvarying vec3 vGroundWorld;\n${groundDetailGLSL}`)
      .replace('#include <color_fragment>', '#include <color_fragment>\ndiffuseColor.rgb *= sandDetail( vGroundWorld );')
      .replace(
        '#include <normal_fragment_maps>',
        `#include <normal_fragment_maps>
        {
          // Terrones del regolito: relieve fino por ruido, solo cerca de la cámara.
          float fade = 1.0 - smoothstep( 6.0, 30.0, length( vGroundWorld - cameraPosition ) );
          if ( fade > 0.0 ) {
            vec2 p = vGroundWorld.xz * 2.7;
            float e = 0.08;
            float n0 = vnoise( p ) + 0.5 * vnoise( p * 2.3 );
            float nx = vnoise( p + vec2( e, 0.0 ) ) + 0.5 * vnoise( ( p + vec2( e, 0.0 ) ) * 2.3 );
            float nz = vnoise( p + vec2( 0.0, e ) ) + 0.5 * vnoise( ( p + vec2( 0.0, e ) ) * 2.3 );
            vec3 gradW = vec3( nx - n0, 0.0, nz - n0 ) / e * ( 0.06 * fade );
            normal = normalize( normal - ( viewMatrix * vec4( gradW, 0.0 ) ).xyz );
          }
        }`,
      );
  };

  const mesh = new THREE.Mesh(geometry, material);
  mesh.receiveShadow = true;
  mesh.castShadow = true;
  return mesh;
}
