import * as THREE from 'three';

const UP = new THREE.Vector3(0, 1, 0);
const SHADOW_HALF = { x: 160, y: 70 };
const MAP_SIZE = 4096;

// Un solo Sol para todos los mapas (así hay un solo mapa de sombras en memoria): cada mapa le da
// su dirección, color e intensidad. Las sombras cubren un recuadro de 320 × 140 m (visto desde el
// sol) que acompaña al rover, y se mueve de a un texel para que los bordes no tiemblen.
export function createSun(renderer) {
  const light = new THREE.DirectionalLight(0xffffff, 1);
  light.castShadow = true;
  light.shadow.mapSize.set(MAP_SIZE, MAP_SIZE);
  Object.assign(light.shadow.camera, {
    left: -SHADOW_HALF.x,
    right: SHADOW_HALF.x,
    top: SHADOW_HALF.y,
    bottom: -SHADOW_HALF.y,
    near: 50,
    far: 1300,
  });
  light.shadow.camera.updateProjectionMatrix();
  light.shadow.bias = -0.0002;
  light.shadow.normalBias = 0.06;
  light.shadow.radius = 4; // con PCFShadowMap, sombras suaves

  const direction = new THREE.Vector3(0, 1, 0);
  const axisX = new THREE.Vector3();
  const axisY = new THREE.Vector3();
  const texel = { x: (2 * SHADOW_HALF.x) / MAP_SIZE, y: (2 * SHADOW_HALF.y) / MAP_SIZE };
  const point = new THREE.Vector3();
  const center = new THREE.Vector3();

  return {
    light,

    // shadowRadius: cuánto se difuminan los bordes de las sombras (sin aire, más nítidas).
    configure({ direction: dir, color, intensity, shadowRadius = 4 }) {
      direction.copy(dir).normalize();
      light.color.set(color);
      light.intensity = intensity;
      light.shadow.radius = shadowRadius;
      axisX.crossVectors(UP, direction).normalize();
      axisY.crossVectors(direction, axisX).normalize();
    },

    // Centra las sombras 55 m por delante del rover.
    focus(x, z, heading, height) {
      const fx = x + Math.sin(heading) * 55;
      const fz = z + Math.cos(heading) * 55;
      point.set(fx, height(fx, fz), fz);
      const cx = Math.round(point.dot(axisX) / texel.x) * texel.x;
      const cy = Math.round(point.dot(axisY) / texel.y) * texel.y;
      center.copy(axisX).multiplyScalar(cx).addScaledVector(axisY, cy).addScaledVector(direction, point.dot(direction));
      light.target.position.copy(center);
      light.position.copy(center).addScaledVector(direction, 700);
      light.target.updateMatrixWorld();
      light.updateMatrixWorld();
      renderer.shadowMap.needsUpdate = true;
    },
  };
}
