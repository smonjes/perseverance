import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';

// Acabado de película sobre la imagen final (ya en sRGB): viñeta y grano.
const GradeShader = {
  name: 'GradeShader',
  uniforms: {
    tDiffuse: { value: null },
    uTime: { value: 0 },
    uVignette: { value: 0.32 },
    uGrain: { value: 0.03 },
  },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4( position, 1.0 );
    }`,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse;
    uniform float uTime;
    uniform float uVignette;
    uniform float uGrain;
    varying vec2 vUv;

    float grainHash( vec2 p ) {
      vec3 p3 = fract( vec3( p.xyx ) * 0.1031 );
      p3 += dot( p3, p3.yzx + 33.33 );
      return fract( ( p3.x + p3.y ) * p3.z );
    }

    void main() {
      vec4 color = texture2D( tDiffuse, vUv );

      // Viñeta: oscurece suavemente las esquinas.
      float r = length( ( vUv - 0.5 ) * vec2( 1.0, 0.9 ) ) / 0.7071;
      color.rgb *= 1.0 - uVignette * smoothstep( 0.45, 1.05, r );

      // Grano de película animado, más visible en sombras y medios tonos.
      vec2 jitter = vec2( fract( uTime * 7.13 ), fract( uTime * 3.71 ) ) * 512.0;
      float g = grainHash( gl_FragCoord.xy + jitter ) - 0.5;
      float lum = dot( color.rgb, vec3( 0.2126, 0.7152, 0.0722 ) );
      color.rgb += g * uGrain * ( 0.4 + 0.6 * ( 1.0 - lum ) );

      gl_FragColor = color;
    }`,
};

// Render en HDR (half float, MSAA 4x) → bloom en el sol → tone mapping ACES y sRGB → viñeta y grano.
export function createPost(renderer, scene, camera) {
  const target = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples: 4 });
  const composer = new EffectComposer(renderer, target);
  const renderPass = new RenderPass(scene, camera);
  composer.addPass(renderPass);
  // Cada mapa ajusta el resplandor (en Marte, solo florece el sol: el disco se sigue leyendo).
  const bloom = new UnrealBloomPass(new THREE.Vector2(1, 1), 0.22, 0.35, 1.1);
  composer.addPass(bloom);
  composer.addPass(new OutputPass());
  const grade = new ShaderPass(GradeShader);
  composer.addPass(grade);

  function resize() {
    composer.setPixelRatio(renderer.getPixelRatio());
    composer.setSize(window.innerWidth, window.innerHeight);
  }
  resize();

  return {
    composer,
    resize,
    update(time) {
      grade.uniforms.uTime.value = time;
    },
    // Cambio de mapa: otra escena y otro resplandor.
    setScene(nextScene) {
      renderPass.scene = nextScene;
    },
    setBloom({ strength, radius, threshold }) {
      bloom.strength = strength;
      bloom.radius = radius;
      bloom.threshold = threshold;
    },
  };
}
