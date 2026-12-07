import * as THREE from 'three';
import { rng, randomUnit, lin } from '../utils.js';

const EARTH_DISTANCE = 2600;
const EARTH_DIAMETER_DEG = 2.3; // la Tierra vista desde la Luna mide ~1,9°: apenas agrandada

// Cielo lunar: negro, con estrellas, el Sol y la Tierra. El grupo acompaña a la cámara.
export function createMoonSky({ sunDir, earthDir }) {
  const group = new THREE.Group();

  // Fondo negro y el Sol: un disco blanco nítido (sin aire no hay halo; el brillo lo pone la óptica).
  const skyMaterial = new THREE.ShaderMaterial({
    uniforms: { uSunDir: { value: sunDir } },
    vertexShader: /* glsl */ `
      varying vec3 vDir;
      void main() {
        vDir = position;
        gl_Position = projectionMatrix * modelViewMatrix * vec4( position, 1.0 );
      }`,
    fragmentShader: /* glsl */ `
      uniform vec3 uSunDir;
      varying vec3 vDir;
      void main() {
        float mu = dot( normalize( vDir ), uSunDir );
        float m = max( mu, 0.0 );
        float disk = smoothstep( 0.9999834, 0.999988, mu );
        vec3 col = vec3( 1.0, 0.98, 0.95 ) * ( disk * 60.0 + 0.5 * pow( m, 4000.0 ) + 0.02 * pow( m, 150.0 ) );
        gl_FragColor = vec4( col, 1.0 );
      }`,
    side: THREE.BackSide,
    depthWrite: false,
  });
  const sky = new THREE.Mesh(new THREE.SphereGeometry(4000, 64, 32), skyMaterial);
  sky.renderOrder = -1;
  sky.frustumCulled = false;
  group.add(sky);

  // Estrellas: pocas brillantes y muchas tenues, con colores apenas azulados o anaranjados.
  const STARS = 3600;
  const rand = rng(77);
  const positions = new Float32Array(STARS * 3);
  const colors = new Float32Array(STARS * 3);
  const sizes = new Float32Array(STARS);
  const tints = [new THREE.Color(0.72, 0.82, 1), new THREE.Color(1, 1, 1), new THREE.Color(1, 0.86, 0.66)];
  for (let i = 0; i < STARS; i++) {
    const d = randomUnit(rand).multiplyScalar(3000);
    positions.set([d.x, d.y, d.z], i * 3);
    const magnitude = Math.pow(rand(), 7);
    const brightness = 0.05 + 1.1 * magnitude;
    const tint = tints[Math.floor(rand() * tints.length)];
    colors.set([tint.r * brightness, tint.g * brightness, tint.b * brightness], i * 3);
    sizes[i] = 1.1 + 1.7 * magnitude;
  }
  const starGeometry = new THREE.BufferGeometry();
  starGeometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  starGeometry.setAttribute('aColor', new THREE.BufferAttribute(colors, 3));
  starGeometry.setAttribute('aSize', new THREE.BufferAttribute(sizes, 1));
  const starUniforms = { uPixelRatio: { value: 1 } };
  const stars = new THREE.Points(
    starGeometry,
    new THREE.ShaderMaterial({
      uniforms: starUniforms,
      vertexShader: /* glsl */ `
        uniform float uPixelRatio;
        attribute vec3 aColor;
        attribute float aSize;
        varying vec3 vColor;
        void main() {
          vColor = aColor;
          gl_Position = projectionMatrix * modelViewMatrix * vec4( position, 1.0 );
          gl_PointSize = aSize * uPixelRatio;
        }`,
      fragmentShader: /* glsl */ `
        varying vec3 vColor;
        void main() {
          float a = 1.0 - smoothstep( 0.15, 0.5, length( gl_PointCoord - 0.5 ) );
          gl_FragColor = vec4( vColor * a, 1.0 );
        }`,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    }),
  );
  stars.frustumCulled = false;
  group.add(stars);

  // La Tierra: océanos, continentes, nubes y hielo procedurales; iluminada por el Sol real de la
  // escena (por eso se ve en fase), con el borde azul de la atmósfera y luces de ciudades en la noche.
  const earthMaterial = new THREE.ShaderMaterial({
    uniforms: { uSunDir: { value: sunDir } },
    vertexShader: /* glsl */ `
      varying vec3 vNormalW;
      varying vec3 vWorld;
      varying vec3 vLocal;
      void main() {
        vLocal = position;
        vNormalW = normalize( mat3( modelMatrix ) * normal );
        vec4 world = modelMatrix * vec4( position, 1.0 );
        vWorld = world.xyz;
        gl_Position = projectionMatrix * viewMatrix * world;
      }`,
    fragmentShader: /* glsl */ `
      uniform vec3 uSunDir;
      varying vec3 vNormalW;
      varying vec3 vWorld;
      varying vec3 vLocal;

      float hash3( vec3 p ) {
        p = fract( p * 0.3183099 + 0.1 );
        p *= 17.0;
        return fract( p.x * p.y * p.z * ( p.x + p.y + p.z ) );
      }
      float noise3( vec3 x ) {
        vec3 i = floor( x );
        vec3 f = fract( x );
        f = f * f * ( 3.0 - 2.0 * f );
        return mix(
          mix( mix( hash3( i ), hash3( i + vec3( 1, 0, 0 ) ), f.x ), mix( hash3( i + vec3( 0, 1, 0 ) ), hash3( i + vec3( 1, 1, 0 ) ), f.x ), f.y ),
          mix( mix( hash3( i + vec3( 0, 0, 1 ) ), hash3( i + vec3( 1, 0, 1 ) ), f.x ), mix( hash3( i + vec3( 0, 1, 1 ) ), hash3( i + vec3( 1, 1, 1 ) ), f.x ), f.y ),
          f.z );
      }
      float fbm3( vec3 p ) {
        float s = 0.0;
        float a = 0.5;
        for ( int i = 0; i < 5; i++ ) {
          s += a * noise3( p );
          p = p * 2.03 + 11.7;
          a *= 0.5;
        }
        return s;
      }

      void main() {
        vec3 p = normalize( vLocal );
        vec3 n = normalize( vNormalW );
        vec3 viewDir = normalize( cameraPosition - vWorld );

        float land = smoothstep( 0.5, 0.535, fbm3( p * 1.9 + vec3( 2.1, 0.7, 5.3 ) ) );
        vec3 ocean = mix( vec3( 0.01, 0.04, 0.13 ), vec3( 0.03, 0.1, 0.25 ), fbm3( p * 4.0 ) );
        vec3 terrain = mix( vec3( 0.07, 0.15, 0.05 ), vec3( 0.42, 0.34, 0.2 ), smoothstep( 0.45, 0.62, fbm3( p * 5.0 + 3.0 ) ) );
        vec3 surface = mix( ocean, terrain, land );
        surface = mix( surface, vec3( 0.85, 0.88, 0.92 ), smoothstep( 0.8, 0.9, abs( p.y ) ) );
        float clouds = smoothstep( 0.52, 0.72, fbm3( p * 3.3 + vec3( 7.0, 1.0, 2.0 ) ) );
        surface = mix( surface, vec3( 0.95 ), clouds * 0.9 );

        float ndl = dot( n, uSunDir );
        float day = smoothstep( -0.12, 0.18, ndl );
        vec3 col = surface * max( ndl, 0.0 ) * 2.4;
        // Reflejo del Sol en el océano.
        vec3 halfway = normalize( uSunDir + viewDir );
        col += vec3( 1.0, 0.95, 0.85 ) * pow( max( dot( n, halfway ), 0.0 ), 60.0 ) * ( 1.0 - land ) * ( 1.0 - clouds ) * day * 1.2;
        // Atmósfera: borde azul del lado iluminado.
        col += vec3( 0.3, 0.55, 1.0 ) * pow( 1.0 - max( dot( n, viewDir ), 0.0 ), 2.5 ) * day * 1.4;
        // Ciudades en el lado de noche.
        col += vec3( 1.0, 0.65, 0.3 ) * land * ( 1.0 - day ) * smoothstep( 0.62, 0.7, fbm3( p * 22.0 ) ) * 0.08;
        gl_FragColor = vec4( col, 1.0 );
      }`,
  });
  const earth = new THREE.Mesh(new THREE.SphereGeometry(1, 96, 64), earthMaterial);
  earth.position.copy(earthDir).multiplyScalar(EARTH_DISTANCE);
  earth.scale.setScalar(EARTH_DISTANCE * Math.tan(THREE.MathUtils.degToRad(EARTH_DIAMETER_DEG / 2)));
  earth.rotation.set(0.41, 2.2, 0);
  earth.name = 'Tierra';
  group.add(earth);

  return {
    group,
    resize(renderer) {
      starUniforms.uPixelRatio.value = renderer.getPixelRatio();
    },
  };
}

// Mapa de entorno para los reflejos del rover: cielo negro arriba, regolito gris abajo.
export function createMoonEnvironment(renderer) {
  const scene = new THREE.Scene();
  const material = new THREE.ShaderMaterial({
    uniforms: { uGround: { value: lin(0x57534e) } },
    vertexShader: /* glsl */ `
      varying vec3 vDir;
      void main() {
        vDir = position;
        gl_Position = projectionMatrix * modelViewMatrix * vec4( position, 1.0 );
      }`,
    fragmentShader: /* glsl */ `
      uniform vec3 uGround;
      varying vec3 vDir;
      void main() {
        float below = 1.0 - smoothstep( -0.05, 0.05, normalize( vDir ).y );
        gl_FragColor = vec4( uGround * below, 1.0 );
      }`,
    side: THREE.BackSide,
  });
  scene.add(new THREE.Mesh(new THREE.SphereGeometry(10, 48, 24), material));
  const pmrem = new THREE.PMREMGenerator(renderer);
  const texture = pmrem.fromScene(scene, 0.03).texture;
  pmrem.dispose();
  return texture;
}
