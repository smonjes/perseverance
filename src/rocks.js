import * as THREE from 'three';
import { mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';
import { perlin, rng, randomUnit, smoothstep, lin } from './utils.js';

// Piedra angulosa: esfera deformada con ruido y "cortada" por planos al azar.
// El color por vértice oscurece la base (oclusión) y tiñe de polvo las caras de arriba
// (`dustTint`: cuánto sube cada canal R, G, B donde se junta el polvo).
function makeRockGeometry(rand, detail, dustTint) {
  let geo = new THREE.IcosahedronGeometry(1, detail);
  geo.deleteAttribute('normal');
  geo.deleteAttribute('uv');
  geo = mergeVertices(geo);

  const planes = [];
  const count = 7 + Math.floor(rand() * 5);
  for (let k = 0; k < count; k++) planes.push({ n: randomUnit(rand), d: 0.6 + rand() * 0.3 });

  const seed = rand() * 100;
  const pos = geo.attributes.position;
  const v = new THREE.Vector3();
  for (let i = 0; i < pos.count; i++) {
    v.fromBufferAttribute(pos, i);
    const r =
      1 +
      0.22 * perlin.noise(v.x * 1.6 + seed, v.y * 1.6, v.z * 1.6) +
      0.06 * perlin.noise(v.x * 5 + seed, v.y * 5, v.z * 5);
    v.multiplyScalar(r);
    for (const p of planes) {
      const over = v.dot(p.n) - p.d;
      if (over > 0) v.addScaledVector(p.n, -over);
    }
    pos.setXYZ(i, v.x, v.y, v.z);
  }
  geo.computeVertexNormals();

  const nor = geo.attributes.normal;
  const colors = new Float32Array(pos.count * 3);
  for (let i = 0; i < pos.count; i++) {
    const ao = 0.5 + 0.5 * smoothstep(-0.75, 0.45, pos.getY(i));
    const dust = 0.6 * smoothstep(0.25, 0.9, nor.getY(i));
    colors[i * 3] = ao * (1 + dustTint[0] * dust);
    colors[i * 3 + 1] = ao * (1 + dustTint[1] * dust);
    colors[i * 3 + 2] = ao * (1 + dustTint[2] * dust);
  }
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  return geo;
}

// Rocas indexadas por celdas, para consultar rápido las que están cerca del rover.
class RockField {
  constructor(cell = 6) {
    this.cell = cell;
    this.cells = new Map();
  }

  add(rock) {
    const key = `${Math.floor(rock.x / this.cell)},${Math.floor(rock.z / this.cell)}`;
    if (!this.cells.has(key)) this.cells.set(key, []);
    this.cells.get(key).push(rock);
  }

  *near(x, z) {
    const cx = Math.floor(x / this.cell);
    const cz = Math.floor(z / this.cell);
    for (let i = -1; i <= 1; i++) {
      for (let j = -1; j <= 1; j++) {
        const list = this.cells.get(`${cx + i},${cz + j}`);
        if (list) yield* list;
      }
    }
  }

  // Altura de las rocas chicas bajo un punto (las ruedas suben por encima). -Infinity si no hay.
  bump(x, z) {
    let h = -Infinity;
    for (const r of this.near(x, z)) {
      if (r.solid) continue;
      const d2 = ((x - r.x) ** 2 + (z - r.z) ** 2) / (r.radius * r.radius);
      if (d2 < 1) h = Math.max(h, r.base + (r.top - r.base) * Math.sqrt(1 - d2));
    }
    return h;
  }

  // Empuje que saca un círculo (el chasis) de las rocas grandes; null si no toca ninguna.
  collide(x, z, radius) {
    let px = 0;
    let pz = 0;
    let hit = false;
    for (const r of this.near(x, z)) {
      if (!r.solid) continue;
      const dx = x - r.x;
      const dz = z - r.z;
      const d = Math.hypot(dx, dz) || 1e-6;
      const overlap = radius + r.radius - d;
      if (overlap > 0) {
        px += (dx / d) * overlap;
        pz += (dz / d) * overlap;
        hit = true;
      }
    }
    return hit ? { x: px, z: pz } : null;
  }
}

// Desde este tamaño (m) una roca frena al rover; las más chicas las trepa con la suspensión.
const SOLID_SIZE = 0.45;

// Rocas de un mapa, repartidas alrededor de `center` hasta `radius` metros.
// - height(x, z): altura del terreno (se llama antes de probability, que puede usar sus datos).
// - probability(x, z, r): probabilidad de que una roca quede en ese punto.
// - size(rand, r): tamaño de cada roca. extras(rand, add): rocas puestas a mano.
// - clearings: zonas libres ({ x, z, r }), por ejemplo donde arranca el rover.
export function createRocks({
  seed,
  center,
  count = 2600,
  radius = 430,
  maxTries = 140000,
  height,
  probability,
  size,
  extras = null,
  clearings = [],
  palette,
  dustTint,
  patchMaterial = null,
  flatShading = false, // caras planas: roca más angulosa (la Luna, con su luz dura)
  coreHalf,
}) {
  const rand = rng(seed);
  // Tres niveles de detalle: las grandes con más polígonos, las lejanas con menos.
  const lods = {
    high: Array.from({ length: 6 }, () => makeRockGeometry(rand, 3, dustTint)),
    mid: Array.from({ length: 6 }, () => makeRockGeometry(rand, 2, dustTint)),
    low: Array.from({ length: 6 }, () => makeRockGeometry(rand, 1, dustTint)),
  };

  const rocks = [];
  const free = (x, z) => clearings.every((c) => Math.hypot(x - c.x, z - c.z) > c.r);
  const add = (x, z, rockSize) => {
    if (free(x, z)) rocks.push({ x, z, size: rockSize });
  };

  for (let tries = 0, placed = 0; placed < count && tries < maxTries; tries++) {
    const r = 5 + Math.pow(rand(), 1.25) * radius;
    const a = rand() * Math.PI * 2;
    const x = center.x + Math.sin(a) * r;
    const z = center.z - Math.cos(a) * r;
    height(x, z);
    if (rand() > probability(x, z, r)) continue;
    add(x, z, size(rand, r));
    placed++;
  }
  extras?.(rand, add);

  const material = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9, metalness: 0, flatShading });
  if (patchMaterial) material.onBeforeCompile = patchMaterial;

  const colors = palette.map(lin);
  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const e = new THREE.Euler();
  const p = new THREE.Vector3();
  const sc = new THREE.Vector3();
  const col = new THREE.Color();
  const field = new RockField();

  // Agrupa por geometría para dibujarlas con InstancedMesh.
  const buckets = new Map();
  rocks.forEach((rock, i) => {
    const inCore = Math.max(Math.abs(rock.x), Math.abs(rock.z)) < coreHalf + 10;
    const lod = rock.size >= 0.5 ? 'high' : inCore ? 'mid' : 'low';
    const key = `${lod}:${i % 6}`;
    if (!buckets.has(key)) buckets.set(key, { geometry: lods[lod][i % 6], list: [] });
    buckets.get(key).list.push(rock);
  });

  const group = new THREE.Group();
  for (const { geometry, list } of buckets.values()) {
    const mesh = new THREE.InstancedMesh(geometry, material, list.length);
    list.forEach((rock, i) => {
      e.set((rand() - 0.5) * 0.5, rand() * Math.PI * 2, (rand() - 0.5) * 0.5);
      q.setFromEuler(e);
      sc.set(rock.size * (0.8 + rand() * 0.5), rock.size * (0.55 + rand() * 0.4), rock.size * (0.8 + rand() * 0.5));
      p.set(rock.x, height(rock.x, rock.z) - rock.size * 0.25, rock.z);
      m.compose(p, q, sc);
      mesh.setMatrixAt(i, m);
      col.copy(colors[Math.floor(rand() * colors.length)]).multiplyScalar(0.85 + rand() * 0.3);
      mesh.setColorAt(i, col);
      field.add({
        x: rock.x,
        z: rock.z,
        radius: 0.85 * Math.max(sc.x, sc.z),
        base: p.y,
        top: p.y + sc.y * 0.8,
        solid: rock.size >= SOLID_SIZE,
      });
    });
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    mesh.frustumCulled = false;
    group.add(mesh);
  }

  return { group, field };
}
