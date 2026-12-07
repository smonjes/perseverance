import * as THREE from 'three';
import { rng, lin } from './utils.js';
import { SUN_DIR } from './atmosphere.js';
import { WIND } from './terrain.js';

// Volumen de polvo que acompaña a la cámara (las partículas lo recorren y reaparecen del otro lado).
const BOX = new THREE.Vector3(70, 6.5, 70);

// Motas de polvo en suspensión: brillan más a contraluz, en dirección al sol.
export function createDust(count = 1400) {
  const rand = rng(99);
  const positions = new Float32Array(count * 3);
  const seeds = new Float32Array(count);
  for (let i = 0; i < count; i++) {
    positions[i * 3] = rand() * BOX.x;
    positions[i * 3 + 1] = rand() * BOX.y;
    positions[i * 3 + 2] = rand() * BOX.z;
    seeds[i] = rand();
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geometry.setAttribute('aSeed', new THREE.BufferAttribute(seeds, 1));

  const uniforms = {
    uTime: { value: 0 },
    uOrigin: { value: new THREE.Vector3() },
    uBox: { value: BOX },
    uWind: { value: new THREE.Vector3(WIND.x * 1.4, 0.04, WIND.y * 1.4) },
    uFocal: { value: 1000 },
    uSunDir: { value: SUN_DIR },
    uColor: { value: lin(0xf5c08a) },
  };

  const material = new THREE.ShaderMaterial({
    uniforms,
    vertexShader: /* glsl */ `
      uniform float uTime;
      uniform vec3 uOrigin;
      uniform vec3 uBox;
      uniform vec3 uWind;
      uniform float uFocal;
      uniform vec3 uSunDir;
      attribute float aSeed;
      varying float vAlpha;
      void main() {
        vec3 p = position + uWind * uTime;
        p += vec3(
          sin( uTime * 0.37 + aSeed * 40.0 ),
          0.4 * sin( uTime * 0.23 + aSeed * 17.0 ),
          cos( uTime * 0.31 + aSeed * 29.0 )
        ) * 0.8;
        p = uOrigin + mod( p - uOrigin, uBox );

        vec4 mv = viewMatrix * vec4( p, 1.0 );
        gl_Position = projectionMatrix * mv;
        float dist = max( - mv.z, 0.01 );
        gl_PointSize = clamp( mix( 0.02, 0.055, aSeed ) * uFocal / dist, 1.0, 14.0 );

        float forward = pow( max( dot( normalize( p - cameraPosition ), uSunDir ), 0.0 ), 6.0 );
        vAlpha = ( 0.03 + 1.4 * forward ) * smoothstep( 0.8, 2.5, dist ) * ( 1.0 - smoothstep( 40.0, 60.0, dist ) );
      }`,
    fragmentShader: /* glsl */ `
      uniform vec3 uColor;
      varying float vAlpha;
      void main() {
        float d = length( gl_PointCoord - 0.5 );
        float a = ( 1.0 - smoothstep( 0.05, 0.5, d ) ) * vAlpha;
        gl_FragColor = vec4( uColor * a * 0.3, 1.0 );
      }`,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });

  const points = new THREE.Points(geometry, material);
  points.frustumCulled = false;

  return {
    points,
    update(time, camera) {
      uniforms.uTime.value = time;
      // El volumen queda por debajo de los ojos: las motas se ven contra el suelo, nunca en el cielo.
      uniforms.uOrigin.value.set(camera.position.x - BOX.x / 2, camera.position.y - 7, camera.position.z - BOX.z * 0.8);
    },
    // Distancia focal en píxeles del buffer, para que el tamaño de las motas sea en metros.
    resize(renderer, camera) {
      const height = renderer.getPixelRatio() * window.innerHeight;
      uniforms.uFocal.value = height / (2 * Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2));
    },
  };
}
