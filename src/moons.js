import * as THREE from 'three';
import { mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';
import { perlin, rng, randomUnit, smoothstep, displayColor } from './utils.js';
import { SUN_DIR, atmosphereUniforms, atmosphereGLSL } from './atmosphere.js';

const MOON_DISTANCE = 1500;

// Cuerpo irregular con cráteres; aShade guarda manchas claras y oscuras del regolito.
function makeMoonGeometry(rand, shape, craterCount, giantCrater) {
  let geo = new THREE.IcosahedronGeometry(1, 18);
  geo.deleteAttribute('normal');
  geo.deleteAttribute('uv');
  geo = mergeVertices(geo);

  const craters = [];
  for (let k = 0; k < craterCount; k++) {
    const r = 0.07 + Math.pow(rand(), 2.2) * 0.28;
    craters.push({ c: randomUnit(rand), r, depth: r * 0.32, rim: r * 0.1 });
  }
  // Un cráter gigante, como Stickney en Fobos.
  if (giantCrater) craters.push({ c: new THREE.Vector3(0.9, 0.3, 0.3).normalize(), r: 0.55, depth: 0.15, rim: 0.035 });

  const seed = rand() * 50;
  const pos = geo.attributes.position;
  const shade = new Float32Array(pos.count);
  const v = new THREE.Vector3();
  for (let i = 0; i < pos.count; i++) {
    v.fromBufferAttribute(pos, i).normalize();
    let h =
      0.09 * perlin.noise(v.x * 1.4 + seed, v.y * 1.4, v.z * 1.4) +
      0.035 * perlin.noise(v.x * 4.2 + seed, v.y * 4.2, v.z * 4.2);
    let floor = 0;
    for (const cr of craters) {
      const d = Math.acos(Math.min(1, v.dot(cr.c))) / cr.r;
      if (d < 1) {
        h += -cr.depth * (1 - d * d) + cr.rim * d * d * d * d;
        floor = Math.max(floor, 1 - d);
      } else if (d < 1.5) {
        h += cr.rim * (1 - smoothstep(1, 1.5, d));
      }
    }
    shade[i] = 0.84 + 0.2 * perlin.noise(v.x * 3 + seed, v.y * 3, v.z * 3) - 0.1 * floor;
    v.multiplyScalar(1 + h).multiply(shape);
    pos.setXYZ(i, v.x, v.y, v.z);
  }
  geo.setAttribute('aShade', new THREE.BufferAttribute(shade, 1));
  geo.computeVertexNormals();
  return geo;
}

// Lado iluminado casi opaco; lado oscuro transparente, como una luna de día tras el polvo.
function makeMoonMaterial(lightDir) {
  return new THREE.ShaderMaterial({
    uniforms: {
      ...atmosphereUniforms,
      uLightDir: { value: lightDir },
      uLitColor: { value: displayColor(0xf0d3b0) },
    },
    vertexShader: /* glsl */ `
      attribute float aShade;
      varying vec3 vNormalW;
      varying vec3 vWorldPos;
      varying float vShade;
      void main() {
        vNormalW = normalize( mat3( modelMatrix ) * normal );
        vec4 worldPos = modelMatrix * vec4( position, 1.0 );
        vWorldPos = worldPos.xyz;
        vShade = aShade;
        gl_Position = projectionMatrix * viewMatrix * worldPos;
      }`,
    fragmentShader: /* glsl */ `
      ${atmosphereGLSL}
      uniform vec3 uLightDir;
      uniform vec3 uLitColor;
      varying vec3 vNormalW;
      varying vec3 vWorldPos;
      varying float vShade;
      void main() {
        float ndl = dot( normalize( vNormalW ), uLightDir );
        float lit = smoothstep( -0.08, 0.3, ndl );
        vec3 col = uLitColor * vShade * ( 0.1 + 0.9 * max( ndl, 0.0 ) );
        vec3 dir = normalize( vWorldPos - cameraPosition );
        float haze = 1.0 - exp( - hazeDepthToSky( cameraPosition, dir ) );
        // Borde suave: el contorno se funde un poco con el cielo polvoriento.
        float limb = smoothstep( 0.0, 0.35, dot( normalize( vNormalW ), - dir ) );
        float alpha = mix( 0.05, 0.92, lit ) * ( 1.0 - 0.55 * haze ) * ( 0.4 + 0.6 * limb );
        gl_FragColor = vec4( col, alpha );
        #include <colorspace_fragment>
      }`,
    transparent: true,
    depthWrite: false,
  });
}

// Fobos y Deimos, fijas en el cielo (acimut: grados a la derecha de -Z; elevación sobre el horizonte).
// El grupo acompaña a la cámara, como el cielo, para que no se desplacen al manejar.
export function createMoons() {
  const rand = rng(2024);
  const specs = [
    // phase: cuánto se inclina la luz hacia la cámara (más = más cara iluminada).
    { name: 'Fobos', shape: [1, 0.82, 0.68], craters: 26, giant: true, azimuth: -17, elevation: 10.5, diameterDeg: 3.4, phase: 0.7, rotation: [0.4, 1.2, 0.3] },
    // Deimos es más redondeada y lisa (su regolito suaviza los cráteres).
    { name: 'Deimos', shape: [1, 0.92, 0.88], craters: 10, giant: false, azimuth: -5, elevation: 15.5, diameterDeg: 2.0, phase: 1.0, rotation: [1.1, 0.3, 0.8] },
  ];

  const group = new THREE.Group();
  for (const spec of specs) {
    const geometry = makeMoonGeometry(rand, new THREE.Vector3(...spec.shape), spec.craters, spec.giant);
    const az = THREE.MathUtils.degToRad(spec.azimuth);
    const el = THREE.MathUtils.degToRad(spec.elevation);
    const dir = new THREE.Vector3(Math.sin(az) * Math.cos(el), Math.sin(el), -Math.cos(az) * Math.cos(el));
    // Licencia cinematográfica: la luz del sol se inclina hacia la cámara para mostrar media luna
    // iluminada del lado del sol (con la geometría real se verían como un hilo finísimo).
    const lightDir = SUN_DIR.clone().addScaledVector(dir, -spec.phase).normalize();
    const moon = new THREE.Mesh(geometry, makeMoonMaterial(lightDir));
    moon.name = spec.name;
    moon.position.copy(dir).multiplyScalar(MOON_DISTANCE);
    moon.scale.setScalar(MOON_DISTANCE * Math.tan(THREE.MathUtils.degToRad(spec.diameterDeg / 2)));
    moon.rotation.set(...spec.rotation);
    group.add(moon);
  }
  return group;
}
