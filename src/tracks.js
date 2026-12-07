import * as THREE from 'three';
import { terrainHeight, terrainNormal, surfaceColor, detailGLSL } from './terrain.js';
import { patchAtmosphere } from './atmosphere.js';
import { WHEEL_X, MIDDLE_WHEEL_Z } from './rover.js';

const CAPACITY = 6000; // secciones por huella (~1 km); al llenarse se descarta la mitad más vieja
const SPACING = 0.18; // m entre secciones
const HALF_WIDTH = 0.3; // la rueda mide ~0,4 m; el resto es la arena que levanta a los costados
const LIFT = 0.025; // apenas sobre el suelo, para que no parpadee

// Forma de la huella: surco con grousers en chevrón y bordes de arena levantada.
// vTrack.x: posición a lo ancho (-1..1); vTrack.y: metros recorridos.
const trackGLSL = /* glsl */ `
  varying vec2 vTrack;
  float trackGroove( vec2 t ) { return 1.0 - smoothstep( 0.58, 0.72, abs( t.x ) ); }
  float trackBerm( vec2 t ) {
    float a = abs( t.x );
    return smoothstep( 0.6, 0.78, a ) * ( 1.0 - smoothstep( 0.82, 1.0, a ) );
  }
  float trackRib( vec2 t ) {
    float phase = t.y / 0.11 + 0.9 * abs( t.x );
    float fade = 1.0 - smoothstep( 0.2, 0.5, fwidth( phase ) ); // se apaga de lejos
    return smoothstep( 0.25, 0.45, abs( fract( phase ) - 0.5 ) ) * fade;
  }
  // Relieve en metros.
  float trackHeight( vec2 t ) {
    return trackGroove( t ) * ( -0.03 + 0.015 * trackRib( t ) ) + 0.015 * trackBerm( t );
  }
  // Normal perturbada por un relieve (Mikkelsen), en unidades reales.
  vec3 perturbTrackNormal( vec3 surfPos, vec3 surfNorm, vec2 dHdxy, float faceDir ) {
    vec3 sigmaX = dFdx( surfPos );
    vec3 sigmaY = dFdy( surfPos );
    vec3 r1 = cross( sigmaY, surfNorm );
    vec3 r2 = cross( surfNorm, sigmaX );
    float det = dot( sigmaX, r1 ) * faceDir;
    vec3 grad = sign( det ) * ( dHdxy.x * r1 + dHdxy.y * r2 );
    return normalize( abs( det ) * surfNorm - grad );
  }
`;

class Ribbon {
  constructor(material) {
    const geometry = new THREE.BufferGeometry();
    const make = (size) => new THREE.BufferAttribute(new Float32Array(CAPACITY * 2 * size), size).setUsage(THREE.DynamicDrawUsage);
    this.attributes = { position: make(3), normal: make(3), color: make(3), aTrack: make(2) };
    for (const [name, attribute] of Object.entries(this.attributes)) geometry.setAttribute(name, attribute);

    const index = new Uint32Array((CAPACITY - 1) * 6);
    for (let i = 0; i < CAPACITY - 1; i++) {
      index.set([2 * i, 2 * i + 1, 2 * i + 2, 2 * i + 1, 2 * i + 3, 2 * i + 2], i * 6);
    }
    geometry.setIndex(new THREE.BufferAttribute(index, 1));
    geometry.setDrawRange(0, 0);

    this.mesh = new THREE.Mesh(geometry, material);
    this.mesh.frustumCulled = false;
    this.mesh.receiveShadow = true;

    this.count = 0;
    this.distance = 0;
    this.last = null;
    this.direction = null;
    this.dirtyFrom = Infinity;
    this.dirtyTo = -1;
    this.color = new THREE.Color();
    this.normal = new THREE.Vector3();
  }

  add(x, z) {
    if (!this.last) {
      this.last = { x, z };
      return;
    }
    const dx = x - this.last.x;
    const dz = z - this.last.z;
    const d = Math.hypot(dx, dz);
    if (d < SPACING) return;
    const dirX = dx / d;
    const dirZ = dz / d;

    if (this.count === 0) {
      this.writeSection(this.last.x, this.last.z, dirX, dirZ);
    } else if (this.direction && dirX * this.direction.x + dirZ * this.direction.z < 0) {
      // Cambio de sentido (marcha atrás): una sección girada en el mismo punto corta la cinta
      // con un tramo de área cero, sin triángulos retorcidos.
      this.writeSection(this.last.x, this.last.z, dirX, dirZ);
    }
    this.distance += d;
    this.writeSection(x, z, dirX, dirZ);
    this.last = { x, z };
    this.direction = { x: dirX, z: dirZ };
  }

  writeSection(x, z, dirX, dirZ) {
    if (this.count >= CAPACITY) this.dropOldestHalf();
    const i = this.count++;
    const { position, normal, color, aTrack } = this.attributes;
    // Derecha según el sentido de avance: los triángulos siempre miran hacia arriba.
    const rightX = -dirZ;
    const rightZ = dirX;
    for (let side = 0; side < 2; side++) {
      const u = side === 0 ? -1 : 1;
      const px = x + rightX * HALF_WIDTH * u;
      const pz = z + rightZ * HALF_WIDTH * u;
      const v = 2 * i + side;
      position.setXYZ(v, px, terrainHeight(px, pz) + LIFT, pz);
      surfaceColor(px, pz, this.color); // usa los datos de la última llamada a terrainHeight
      color.setXYZ(v, this.color.r, this.color.g, this.color.b);
      terrainNormal(px, pz, this.normal);
      normal.setXYZ(v, this.normal.x, this.normal.y, this.normal.z);
      aTrack.setXY(v, u, this.distance);
    }
    this.dirtyFrom = Math.min(this.dirtyFrom, i);
    this.dirtyTo = Math.max(this.dirtyTo, i);
  }

  dropOldestHalf() {
    const keep = CAPACITY / 2;
    for (const attribute of Object.values(this.attributes)) {
      const stride = 2 * attribute.itemSize;
      attribute.array.copyWithin(0, (CAPACITY - keep) * stride, CAPACITY * stride);
    }
    this.count = keep;
    this.dirtyFrom = 0;
    this.dirtyTo = keep - 1;
  }

  // Sube a la GPU solo las secciones nuevas.
  flush() {
    if (this.dirtyTo < 0) return;
    for (const attribute of Object.values(this.attributes)) {
      const stride = 2 * attribute.itemSize;
      attribute.clearUpdateRanges();
      attribute.addUpdateRange(this.dirtyFrom * stride, (this.dirtyTo - this.dirtyFrom + 1) * stride);
      attribute.needsUpdate = true;
    }
    this.mesh.geometry.setDrawRange(0, Math.max(0, (this.count - 1) * 6));
    this.dirtyFrom = Infinity;
    this.dirtyTo = -1;
  }
}

// Huellas de las ruedas izquierdas y derechas (las tres de cada lado pisan la misma línea).
export function createTracks() {
  const material = new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughness: 1,
    metalness: 0,
    transparent: true,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -4,
  });
  material.onBeforeCompile = (shader) => {
    patchAtmosphere(shader);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec2 aTrack;\nvarying vec2 vTrack;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvTrack = aTrack;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\n${detailGLSL}\n${trackGLSL}`)
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
        {
          float groove = trackGroove( vTrack );
          float rib = trackRib( vTrack );
          // La rueda remueve el polvo de la superficie y deja ver arena más oscura.
          diffuseColor.rgb *= sandDetail( vAtmoWorldPos ) * mix( 1.0, 0.8 + 0.07 * rib, groove ) * ( 1.0 + 0.05 * trackBerm( vTrack ) );
          diffuseColor.a *= 1.0 - smoothstep( 0.86, 1.0, abs( vTrack.x ) );
        }`,
      )
      .replace(
        '#include <normal_fragment_maps>',
        `#include <normal_fragment_maps>
        {
          float h = trackHeight( vTrack );
          normal = perturbTrackNormal( - vViewPosition, normal, vec2( dFdx( h ), dFdy( h ) ), faceDirection );
        }`,
      );
  };

  const left = new Ribbon(material);
  const right = new Ribbon(material);
  const group = new THREE.Group();
  group.add(left.mesh, right.mesh);
  const point = { x: 0, z: 0 };

  return {
    group,
    update(rover) {
      rover.toWorld(WHEEL_X, MIDDLE_WHEEL_Z, point);
      left.add(point.x, point.z);
      rover.toWorld(-WHEEL_X, MIDDLE_WHEEL_Z, point);
      right.add(point.x, point.z);
    },
    flush() {
      left.flush();
      right.flush();
    },
    points: () => left.count + right.count,
  };
}
