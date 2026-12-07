import { defineConfig } from 'vite';

// Pre-empaqueta three y todos los addons que usa la escena, juntos, al iniciar el servidor.
// Si Vite los descubre de a uno mientras corre, los reempaqueta en tandas con versiones distintas
// y recarga la página a mitad de carga (peticiones abortadas en /node_modules/.vite/deps/).
export default defineConfig({
  optimizeDeps: {
    include: [
      'three',
      'three/addons/math/ImprovedNoise.js',
      'three/addons/utils/BufferGeometryUtils.js',
      'three/addons/loaders/GLTFLoader.js',
      'three/addons/loaders/DRACOLoader.js',
      'three/addons/postprocessing/EffectComposer.js',
      'three/addons/postprocessing/RenderPass.js',
      'three/addons/postprocessing/UnrealBloomPass.js',
      'three/addons/postprocessing/OutputPass.js',
      'three/addons/postprocessing/ShaderPass.js',
    ],
  },
});
