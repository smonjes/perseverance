import * as THREE from 'three';
import { fbm2, noise2, smoothstep, clamp01, lin } from './utils.js';
import { patchAtmosphere } from './atmosphere.js';

// El origen (0, 0) es el punto de partida; la vista inicial mira hacia -Z.

// Dirección hacia donde sopla el viento: las caras de avalancha de las dunas miran hacia acá.
export const WIND = new THREE.Vector2(-0.934, 0.358).normalize();
const RIPPLE_DIR = WIND.clone().rotateAround(new THREE.Vector2(0, 0), THREE.MathUtils.degToRad(25));
const DUNE_WAVELENGTH = 46;
const CREST = 0.74; // posición de la cresta dentro del perfil de la duna (0..1)

// Zona transitable: un cuadrado de 256 m con vértices cada 0,5 m (detalle para las ruedas).
export const CORE_HALF = 128;
const CORE_STEP = 0.5;
const TERRAIN_LIMIT = 9500;

// Mesa a la izquierda (~1,3 km) y borde del cráter en el horizonte (~4 km).
const MESA = { x: -650, z: -1150, radius: 160, height: 70 };
const CRATER = { x: -1500, z: 4000, radius: 8000, height: 300 };

// Datos del último punto evaluado por terrainHeight (para colores, rocas y ondulaciones).
export const sample = { dune: 0, mask: 0, ripple: 0 };

// 1 = campo de dunas, 0 = llanura rocosa.
export function duneMask(x, z) {
  return smoothstep(-0.3, 0.15, fbm2(x * 0.0026, z * 0.0026, 2, 3.7));
}

// Perfil asimétrico: ladera de barlovento suave y cara de avalancha empinada, con cresta marcada.
function duneProfile(p) {
  if (p < CREST) return Math.pow(p / CREST, 1.35);
  return Math.pow(1 - (p - CREST) / (1 - CREST), 1.7);
}

export function terrainHeight(x, z) {
  const r = Math.hypot(x, z);

  // Lomas amplias.
  let h = 16 * fbm2(x * 0.0022, z * 0.0022, 3, 1.3);

  // Campo de dunas: definido por ruido, y siempre alrededor del punto de partida.
  const mask = Math.max(duneMask(x, z), 1 - smoothstep(60, 150, r));

  // Rugosidad en las zonas rocosas (solo cerca; de lejos no se distingue).
  const roughFade = 1 - smoothstep(350, 650, r);
  if (roughFade > 0) h += 2 * fbm2(x * 0.02, z * 0.02, 3, 8.9) * (1 - 0.8 * mask) * roughFade;

  let dune = 0.45;
  let ripple = 0;
  const duneFade = 1 - smoothstep(700, 1200, r);
  if (duneFade > 0 && mask > 0) {
    // Dunas transversales con crestas sinuosas.
    const warp = 26 * noise2(x * 0.0045, z * 0.0045, 4.2) + 5 * noise2(x * 0.018, z * 0.018, 6.6);
    const u = (x * WIND.x + z * WIND.y + warp) / DUNE_WAVELENGTH;
    const p = u - Math.floor(u);
    const prof = duneProfile(p);
    const ampNoise = smoothstep(-0.35, 0.4, noise2(x * 0.006, z * 0.006, 2.1));
    const amp = 7.5 * Math.max(ampNoise, 0.85 * (1 - smoothstep(40, 120, r))) * mask * duneFade;
    h += amp * prof;

    const relief = smoothstep(0, 3, amp);
    dune = prof * relief + 0.45 * (1 - relief);
    // Ondulaciones de viento: sobre la arena, pero no en la cara de avalancha.
    ripple = mask * (1 - smoothstep(CREST - 0.01, CREST + 0.04, p) * relief);

    // En relieve solo dentro de la zona transitable, donde la malla tiene detalle para mostrarlas.
    const rippleFade = 1 - smoothstep(110, 126, Math.max(Math.abs(x), Math.abs(z)));
    if (rippleFade > 0) {
      const rp = (x * RIPPLE_DIR.x + z * RIPPLE_DIR.y + 1.6 * noise2(x * 0.07, z * 0.07, 3.3)) / 2.4;
      const f = rp - Math.floor(rp);
      const tri = f < 0.65 ? f / 0.65 : (1 - f) / 0.35;
      h += 0.11 * tri * tri * (3 - 2 * tri) * rippleFade * ripple;
    }
  }

  // Mesa de bordes abruptos.
  const md = Math.hypot(x - MESA.x, z - MESA.z);
  if (md < MESA.radius * 1.3 + 90) {
    const edge = MESA.radius * (1 + 0.2 * noise2(x * 0.008, z * 0.008, 7.7));
    h += (1 - smoothstep(edge - 5, edge + 70, md)) * (MESA.height + 4 * noise2(x * 0.03, z * 0.03, 8.8));
  }

  // Borde del cráter: cordón montañoso irregular, con la meseta exterior detrás.
  const t = Math.hypot(x - CRATER.x, z - CRATER.z) - CRATER.radius;
  if (t > -3500) {
    const ang = Math.atan2(z - CRATER.z, x - CRATER.x);
    // Macizos de distinta altura, con picos irregulares encima (nada de serrucho parejo).
    const massif = 0.7 + 0.6 * (0.5 + 0.5 * noise2(ang * 3.2, 7.5, 4.4));
    const ridge =
      0.5 * (1 - Math.abs(noise2(ang * 7, 0.5, 9.1))) +
      0.3 * (1 - Math.abs(noise2(ang * 23, 3.5, 2.7))) +
      0.2 * (1 - Math.abs(noise2(ang * 71, 5.5, 1.9)));
    const w = t < 0 ? 1000 : 1800;
    let rim = Math.exp(-(t * t) / (w * w)) * (0.45 + 0.75 * ridge) * massif;
    if (t > 0) rim = Math.max(rim, (0.45 + 0.2 * ridge) * massif);
    h += CRATER.height * rim + 25 * fbm2(x * 0.005, z * 0.005, 3, 6.1) * smoothstep(-2500, -500, t);
  }

  sample.dune = dune;
  sample.mask = mask;
  sample.ripple = ripple;
  return h;
}

// Normal del terreno por diferencias finitas.
export function terrainNormal(x, z, target = new THREE.Vector3()) {
  const e = 0.25;
  const dx = terrainHeight(x + e, z) - terrainHeight(x - e, z);
  const dz = terrainHeight(x, z + e) - terrainHeight(x, z - e);
  return target.set(-dx, 2 * e, -dz).normalize();
}

// ───────────────────────────── Color de la superficie ─────────────────────────────

const SAND_TROUGH = lin(0x7d3c1f);
const SAND = lin(0xb96c3c);
const SAND_CREST = lin(0xd9a066);
const GROUND = lin(0x6b3621);
const GROUND_LIGHT = lin(0x9a5b37);
const BASALT = lin(0x5c3a2c); // arena basáltica oscura que se junta en los valles
const cSand = new THREE.Color();

// Albedo del suelo en (x, z). Usa `sample`: llamar justo después de terrainHeight(x, z).
export function surfaceColor(x, z, target) {
  const v = 0.5 + 0.5 * noise2(x * 0.045, z * 0.045, 11.5);
  const t = clamp01(sample.dune + (v - 0.5) * 0.3);
  cSand
    .copy(SAND_TROUGH)
    .lerp(SAND, smoothstep(0, 0.55, t))
    .lerp(SAND_CREST, smoothstep(0.6, 1, t) * 0.75);
  // Manchas de arena oscura en los valles: rompen la uniformidad.
  const patch = smoothstep(0.05, 0.45, noise2(x * 0.004, z * 0.004, 31.7));
  cSand.lerp(BASALT, 0.45 * patch * (1 - smoothstep(0.15, 0.55, sample.dune)));
  target.copy(GROUND).lerp(GROUND_LIGHT, v).lerp(cSand, sample.mask);
  return target.multiplyScalar(0.92 + 0.16 * (0.5 + 0.5 * noise2(x * 0.0015, z * 0.0015, 41.1)));
}

// Punto de la vista inicial: la cresta de duna más cercana al origen.
export function findCameraSpot() {
  let best = null;
  let highest = { x: 0, z: 0, h: -Infinity };
  for (let i = -25; i <= 25; i++) {
    for (let j = -25; j <= 25; j++) {
      const h = terrainHeight(i, j);
      if (h > highest.h) highest = { x: i, z: j, h };
      const d = Math.hypot(i, j);
      if (sample.dune > 0.96 && (!best || d < best.d)) best = { x: i, z: j, h, d };
    }
  }
  return best ?? highest;
}

// Ruido de valor y variación fina del color de la arena (compartido con las huellas).
export const detailGLSL = /* glsl */ `
  float detailHash( vec2 p ) {
    p = fract( p * vec2( 123.34, 456.21 ) );
    p += dot( p, p + 45.32 );
    return fract( p.x * p.y );
  }
  float vnoise( vec2 p ) {
    vec2 i = floor( p );
    vec2 f = fract( p );
    vec2 u = f * f * ( 3.0 - 2.0 * f );
    float a = detailHash( i );
    float b = detailHash( i + vec2( 1.0, 0.0 ) );
    float c = detailHash( i + vec2( 0.0, 1.0 ) );
    float d = detailHash( i + vec2( 1.0, 1.0 ) );
    return mix( mix( a, b, u.x ), mix( c, d, u.x ), u.y );
  }
  // Solo cerca de la cámara: de lejos parpadearía.
  float sandDetail( vec3 worldPos ) {
    float fade = 1.0 - smoothstep( 25.0, 160.0, length( worldPos - cameraPosition ) );
    float n = 0.6 * vnoise( worldPos.xz * 1.3 ) + 0.4 * vnoise( worldPos.xz * 4.7 );
    return mix( 1.0, 0.84 + 0.3 * n, fade );
  }
`;

// ─────────────────────────────── Malla ───────────────────────────────
// Núcleo cuadrado y uniforme (la zona transitable) rodeado de anillos cuadrados cada vez más
// anchos hasta el horizonte. Los anillos comparten los vértices del borde del núcleo y entre sí,
// así que no hay costuras; cuando sobran vértices a lo largo de un anillo se usa la mitad.
export function createTerrain() {
  const N = Math.round((2 * CORE_HALF) / CORE_STEP);

  const rings = [];
  let half = CORE_HALF;
  let step = CORE_STEP;
  let count = 4 * N;
  while (half < TERRAIN_LIMIT) {
    step *= 1.025;
    half += step;
    if (count > 512 && (8 * half) / count < 0.5 * step) count /= 2;
    rings.push({ half, count });
  }

  const total = (N + 1) * (N + 1) + rings.reduce((sum, ring) => sum + ring.count, 0);
  const positions = new Float32Array(total * 3);
  const colors = new Float32Array(total * 3);
  const sand = new Float32Array(total);
  const color = new THREE.Color();
  let next = 0;

  function addVertex(x, z) {
    const i = next++;
    positions[i * 3] = x;
    positions[i * 3 + 1] = terrainHeight(x, z);
    positions[i * 3 + 2] = z;
    surfaceColor(x, z, color);
    colors[i * 3] = color.r;
    colors[i * 3 + 1] = color.g;
    colors[i * 3 + 2] = color.b;
    sand[i] = sample.ripple;
    return i;
  }

  for (let j = 0; j <= N; j++) {
    for (let i = 0; i <= N; i++) addVertex(-CORE_HALF + i * CORE_STEP, -CORE_HALF + j * CORE_STEP);
  }

  let indexCount = N * N * 6;
  let previousCount = 4 * N;
  for (const ring of rings) {
    indexCount += ring.count === previousCount ? ring.count * 6 : ring.count * 9;
    previousCount = ring.count;
  }
  const indices = new Uint32Array(indexCount);
  let k = 0;
  const triangle = (a, b, c) => {
    indices[k++] = a;
    indices[k++] = b;
    indices[k++] = c;
  };

  const core = (i, j) => j * (N + 1) + i;
  for (let j = 0; j < N; j++) {
    for (let i = 0; i < N; i++) {
      triangle(core(i, j), core(i, j + 1), core(i + 1, j));
      triangle(core(i + 1, j), core(i, j + 1), core(i + 1, j + 1));
    }
  }

  // Borde del núcleo, recorrido en el mismo orden que los anillos: frente, derecha, fondo, izquierda.
  let previous = new Uint32Array(4 * N);
  for (let s = 0; s < 4 * N; s++) {
    const side = Math.floor(s / N);
    const t = s % N;
    previous[s] = side === 0 ? core(t, 0) : side === 1 ? core(N, t) : side === 2 ? core(N - t, N) : core(0, N - t);
  }

  for (const ring of rings) {
    const current = new Uint32Array(ring.count);
    const H = ring.half;
    for (let s = 0; s < ring.count; s++) {
      const u = (4 * s) / ring.count;
      const side = Math.floor(u);
      const a = -H + 2 * H * (u - side);
      if (side === 0) current[s] = addVertex(a, -H);
      else if (side === 1) current[s] = addVertex(H, a);
      else if (side === 2) current[s] = addVertex(-a, H);
      else current[s] = addVertex(-H, -a);
    }

    const C = previous.length;
    if (ring.count === C) {
      for (let s = 0; s < C; s++) {
        const a = previous[s];
        const b = previous[(s + 1) % C];
        const c = current[s];
        const d = current[(s + 1) % C];
        triangle(a, b, c);
        triangle(b, d, c);
      }
    } else {
      // Anillo con la mitad de vértices: tres triángulos por tramo, sin dejar huecos.
      const M = ring.count;
      for (let j = 0; j < M; j++) {
        const f0 = previous[2 * j];
        const f1 = previous[2 * j + 1];
        const f2 = previous[(2 * j + 2) % C];
        const c0 = current[j];
        const c1 = current[(j + 1) % M];
        triangle(f0, f1, c0);
        triangle(f1, c1, c0);
        triangle(f1, f2, c1);
      }
    }
    previous = current;
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geometry.setAttribute('aSand', new THREE.BufferAttribute(sand, 1));
  geometry.setIndex(new THREE.BufferAttribute(indices, 1));
  geometry.computeVertexNormals();

  const material = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.96, metalness: 0 });
  material.onBeforeCompile = (shader) => {
    patchAtmosphere(shader);
    shader.uniforms.uRippleDir = { value: RIPPLE_DIR };

    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float aSand;\nvarying float vSand;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvSand = aSand;');

    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\nvarying float vSand;\nuniform vec2 uRippleDir;\n${detailGLSL}`)
      .replace('#include <color_fragment>', '#include <color_fragment>\ndiffuseColor.rgb *= sandDetail( vAtmoWorldPos );')
      .replace(
        '#include <normal_fragment_maps>',
        `#include <normal_fragment_maps>
        {
          // Ondulitas de viento (normal procedural), se apagan al alejarse para no parpadear.
          vec2 rp = vAtmoWorldPos.xz;
          float ph = dot( rp, uRippleDir ) / 0.38 + 2.2 * vnoise( rp * 0.35 );
          float fade = ( 1.0 - smoothstep( 0.15, 0.45, fwidth( ph ) ) ) * vSand;
          vec3 gradW = vec3( uRippleDir.x, 0.0, uRippleDir.y ) * ( 0.32 * cos( 6.2831853 * ph ) * fade );
          normal = normalize( normal - ( viewMatrix * vec4( gradW, 0.0 ) ).xyz );
        }`,
      );
  };

  const mesh = new THREE.Mesh(geometry, material);
  mesh.receiveShadow = true;
  mesh.castShadow = true;
  return mesh;
}
