import * as THREE from 'three';

// Ruido de valor y variación fina del color del suelo (compartido por los mapas y las huellas).
export const groundDetailGLSL = /* glsl */ `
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

// Malla de suelo: núcleo cuadrado y uniforme (la zona transitable) rodeado de anillos cuadrados
// cada vez más anchos hasta el horizonte. Los anillos comparten los vértices del borde del núcleo
// y entre sí, así que no hay costuras; cuando sobran vértices a lo largo de un anillo se usa la mitad.
// `vertex(x, z, out)` devuelve la altura y completa out.color (THREE.Color) y out.extra (un número
// que se guarda en el atributo `extraName`, si se pide).
export function buildGroundGeometry({ coreHalf, coreStep, limit, vertex, extraName = null }) {
  const N = Math.round((2 * coreHalf) / coreStep);

  const rings = [];
  let half = coreHalf;
  let step = coreStep;
  let count = 4 * N;
  while (half < limit) {
    step *= 1.025;
    half += step;
    if (count > 512 && (8 * half) / count < 0.5 * step) count /= 2;
    rings.push({ half, count });
  }

  const total = (N + 1) * (N + 1) + rings.reduce((sum, ring) => sum + ring.count, 0);
  const positions = new Float32Array(total * 3);
  const colors = new Float32Array(total * 3);
  const extras = extraName ? new Float32Array(total) : null;
  const out = { color: new THREE.Color(), extra: 0 };
  let next = 0;

  function addVertex(x, z) {
    const i = next++;
    out.extra = 0;
    positions[i * 3] = x;
    positions[i * 3 + 1] = vertex(x, z, out);
    positions[i * 3 + 2] = z;
    colors[i * 3] = out.color.r;
    colors[i * 3 + 1] = out.color.g;
    colors[i * 3 + 2] = out.color.b;
    if (extras) extras[i] = out.extra;
    return i;
  }

  for (let j = 0; j <= N; j++) {
    for (let i = 0; i <= N; i++) addVertex(-coreHalf + i * coreStep, -coreHalf + j * coreStep);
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
  if (extras) geometry.setAttribute(extraName, new THREE.BufferAttribute(extras, 1));
  geometry.setIndex(new THREE.BufferAttribute(indices, 1));
  geometry.computeVertexNormals();
  return geometry;
}
