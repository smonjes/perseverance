import * as THREE from 'three';
import { ImprovedNoise } from 'three/addons/math/ImprovedNoise.js';

// ───────────────────────────── Ruido ─────────────────────────────

export const perlin = new ImprovedNoise();
export const noise2 = (x, z, seed) => perlin.noise(x, z, seed);

export function fbm2(x, z, octaves, seed) {
  let sum = 0;
  let amp = 0.5;
  let freq = 1;
  for (let i = 0; i < octaves; i++) {
    sum += amp * perlin.noise(x * freq, z * freq, seed + i * 17.13);
    freq *= 2.03;
    amp *= 0.5;
  }
  return sum;
}

// ─────────────────────────── Aleatorio ───────────────────────────

// Aleatorio con semilla (mulberry32): la escena sale idéntica en cada carga.
export function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function randomUnit(rand) {
  const u = rand() * 2 - 1;
  const t = rand() * Math.PI * 2;
  const s = Math.sqrt(1 - u * u);
  return new THREE.Vector3(s * Math.cos(t), u, s * Math.sin(t));
}

// ──────────────────────────── Matemática ────────────────────────────

export const clamp01 = (v) => Math.min(1, Math.max(0, v));

export function smoothstep(a, b, x) {
  const t = clamp01((x - a) / (b - a));
  return t * t * (3 - 2 * t);
}

// ───────────────────────────── Color ─────────────────────────────

// Color lineal a partir de un hex sRGB (albedos, luces, vertex colors).
export const lin = (hex) => new THREE.Color(hex);

// Tone mapping ACES tal como lo implementa three.js (tonemapping_pars_fragment).
const acesFit = (v) => (v * (v + 0.0245786) - 0.000090537) / (v * (0.983729 * v + 0.432951) + 0.238081);

function acesToneMap([r, g, b], exposure) {
  const k = exposure / 0.6;
  r *= k;
  g *= k;
  b *= k;
  const x = acesFit(0.59719 * r + 0.35458 * g + 0.04823 * b);
  const y = acesFit(0.076 * r + 0.90834 * g + 0.01566 * b);
  const z = acesFit(0.0284 * r + 0.13383 * g + 0.83777 * b);
  return [
    1.60475 * x - 0.53108 * y - 0.07367 * z,
    -0.10208 * x + 1.10813 * y - 0.00605 * z,
    -0.00327 * x - 0.07276 * y + 1.07602 * z,
  ].map(clamp01);
}

// Color lineal (antes del tone mapping) que en pantalla se ve exactamente como `hex`.
// Sirve para elegir los colores del cielo y la bruma pensando en el resultado final.
export function displayColor(hex, exposure = 1) {
  const c = new THREE.Color(hex);
  const target = [c.r, c.g, c.b];
  let x = [...target];
  for (let i = 0; i < 80; i++) {
    const out = acesToneMap(x, exposure);
    x = x.map((v, k) => Math.max(0, v * (target[k] / Math.max(out[k], 1e-6))));
  }
  return new THREE.Color(x[0], x[1], x[2]);
}
