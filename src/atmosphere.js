import * as THREE from 'three';
import { displayColor, lin } from './utils.js';

// ─────────────────────────────── Sol ───────────────────────────────
// Sol de tarde: bajo y a la derecha del encuadre (la cámara mira hacia -Z).

const SUN_ELEVATION = THREE.MathUtils.degToRad(9);
const SUN_AZIMUTH = THREE.MathUtils.degToRad(24);

export const SUN_DIR = new THREE.Vector3(
  Math.sin(SUN_AZIMUTH) * Math.cos(SUN_ELEVATION),
  Math.sin(SUN_ELEVATION),
  -Math.cos(SUN_AZIMUTH) * Math.cos(SUN_ELEVATION),
).normalize();

// ─────────────── Polvo en suspensión (compartido por toda la escena) ───────────────
// Los colores se eligen como se verán en pantalla (displayColor compensa el tone mapping).

export const atmosphereUniforms = {
  uSunDir: { value: SUN_DIR },
  uHazeColor: { value: displayColor(0xcd9a6b) }, // bruma en el horizonte, lejos del sol
  uHazeSunColor: { value: displayColor(0xf2cf9f) }, // bruma a contraluz, hacia el sol
  uSkyMid: { value: displayColor(0xb47b50) }, // cielo alto
  uSkyZenith: { value: displayColor(0x7e4d38) }, // cenit
  uHazeDensity: { value: 0.0014 }, // densidad del polvo a nivel del suelo (1/m)
  uHazeFalloff: { value: 0.009 }, // cuánto se aclara con la altura (1/m)
};

export const atmosphereGLSL = /* glsl */ `
  uniform vec3 uSunDir;
  uniform vec3 uHazeColor;
  uniform vec3 uHazeSunColor;
  uniform vec3 uSkyMid;
  uniform vec3 uSkyZenith;
  uniform float uHazeDensity;
  uniform float uHazeFalloff;

  // Luz que el polvo dispersa hacia la cámara: más clara y cálida hacia el sol.
  vec3 hazeRadiance( vec3 dir ) {
    float mu = max( dot( dir, uSunDir ), 0.0 );
    return mix( uHazeColor, uHazeSunColor, pow( mu, 5.0 ) );
  }

  // Profundidad óptica de un polvo que se adelgaza con la altura, a lo largo de un rayo.
  float hazeDepth( vec3 ro, vec3 rd, float dist ) {
    float k = uHazeFalloff * rd.y;
    float span = abs( k ) < 1e-6 ? dist : ( 1.0 - exp( - k * dist ) ) / k;
    return uHazeDensity * exp( - uHazeFalloff * ro.y ) * span;
  }

  // Lo mismo, pero hasta el cielo (rayo infinito hacia arriba).
  float hazeDepthToSky( vec3 ro, vec3 rd ) {
    return uHazeDensity * exp( - uHazeFalloff * ro.y ) / ( uHazeFalloff * max( rd.y, 1e-4 ) );
  }
`;

// Agrega el polvo a un material estándar de three.js (terreno, rocas): reemplaza la niebla.
export function patchAtmosphere(shader) {
  Object.assign(shader.uniforms, atmosphereUniforms);

  shader.vertexShader = shader.vertexShader
    .replace('#include <common>', '#include <common>\nvarying vec3 vAtmoWorldPos;')
    .replace(
      '#include <fog_vertex>',
      `#include <fog_vertex>
      vec4 atmoWorld = vec4( transformed, 1.0 );
      #ifdef USE_INSTANCING
        atmoWorld = instanceMatrix * atmoWorld;
      #endif
      vAtmoWorldPos = ( modelMatrix * atmoWorld ).xyz;`,
    );

  shader.fragmentShader = shader.fragmentShader
    .replace('#include <common>', `#include <common>\nvarying vec3 vAtmoWorldPos;\n${atmosphereGLSL}`)
    .replace(
      '#include <fog_fragment>',
      `{
        vec3 atmoRay = vAtmoWorldPos - cameraPosition;
        float atmoDist = length( atmoRay );
        vec3 atmoDir = atmoRay / max( atmoDist, 1e-4 );
        float atmoAmt = 1.0 - exp( - hazeDepth( cameraPosition, atmoDir, atmoDist ) );
        gl_FragColor.rgb = mix( gl_FragColor.rgb, hazeRadiance( atmoDir ), atmoAmt );
      }`,
    );
}

// ─────────────────────────────── Cielo ───────────────────────────────

export function createSky() {
  const material = new THREE.ShaderMaterial({
    uniforms: {
      ...atmosphereUniforms,
      uGlowColor: { value: new THREE.Color(1.0, 0.6, 0.3) },
      uHaloColor: { value: new THREE.Color(0.55, 0.65, 0.8) },
      uSunColor: { value: new THREE.Color(1.0, 0.9, 0.74).multiplyScalar(45) },
    },
    vertexShader: /* glsl */ `
      varying vec3 vDir;
      void main() {
        vDir = position;
        gl_Position = projectionMatrix * modelViewMatrix * vec4( position, 1.0 );
      }`,
    fragmentShader: /* glsl */ `
      ${atmosphereGLSL}
      uniform vec3 uGlowColor;
      uniform vec3 uHaloColor;
      uniform vec3 uSunColor;
      varying vec3 vDir;

      void main() {
        vec3 dir = normalize( vDir );
        float up = max( dir.y, 0.0 );
        float mu = dot( dir, uSunDir );
        float m = max( mu, 0.0 );

        // Cielo alto: caramelo que se oscurece hacia el cenit, con el resplandor del sol.
        vec3 sky = mix( uSkyMid, uSkyZenith, smoothstep( 0.05, 0.85, up ) );
        sky += uGlowColor * ( 0.35 * pow( m, 12.0 ) + 0.18 * pow( m, 3.0 ) );
        sky += uHaloColor * pow( m, 350.0 ); // halo frío alrededor del sol, típico de Marte

        // Polvo entre la cámara y el cielo: más espeso cerca del horizonte.
        float tau = hazeDepthToSky( cameraPosition, dir );
        vec3 col = mix( sky, hazeRadiance( dir ), 1.0 - exp( - tau ) );

        // Disco solar con su corona, atenuados y enrojecidos por el polvo.
        vec3 trans = exp( - tau * vec3( 0.85, 1.0, 1.3 ) );
        float disk = smoothstep( 0.99994, 0.999955, mu );
        col += ( uSunColor * disk + uHaloColor * 3.0 * pow( m, 3000.0 ) ) * trans;

        gl_FragColor = vec4( col, 1.0 );
        #include <colorspace_fragment>
      }`,
    side: THREE.BackSide,
    depthWrite: false,
  });

  const sky = new THREE.Mesh(new THREE.SphereGeometry(4000, 64, 32), material);
  sky.renderOrder = -1;
  sky.frustumCulled = false;
  return sky;
}

// Mapa de entorno (cielo caramelo arriba, arena abajo) para los reflejos del metal del rover.
export function createEnvironmentMap(renderer) {
  const scene = new THREE.Scene();
  const material = new THREE.ShaderMaterial({
    uniforms: { ...atmosphereUniforms, uGround: { value: lin(0x6e3a22) } },
    vertexShader: /* glsl */ `
      varying vec3 vDir;
      void main() {
        vDir = position;
        gl_Position = projectionMatrix * modelViewMatrix * vec4( position, 1.0 );
      }`,
    fragmentShader: /* glsl */ `
      ${atmosphereGLSL}
      uniform vec3 uGround;
      varying vec3 vDir;
      void main() {
        vec3 dir = normalize( vDir );
        vec3 high = mix( uSkyMid, uSkyZenith, smoothstep( 0.1, 0.9, dir.y ) );
        vec3 sky = mix( hazeRadiance( dir ), high, smoothstep( 0.0, 0.5, dir.y ) );
        gl_FragColor = vec4( mix( uGround, sky, smoothstep( -0.04, 0.04, dir.y ) ), 1.0 );
      }`,
    side: THREE.BackSide,
  });
  scene.add(new THREE.Mesh(new THREE.SphereGeometry(10, 48, 24), material));
  const pmrem = new THREE.PMREMGenerator(renderer);
  const texture = pmrem.fromScene(scene, 0.03).texture;
  pmrem.dispose();
  return texture;
}
