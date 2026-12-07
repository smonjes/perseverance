import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { DRACOLoader } from 'three/addons/loaders/DRACOLoader.js';

// Medidas del modelo oficial (en metros, igual que el rover real): ruedas a ±1,15 m del eje,
// delanteras a +1,10 m, centrales a -0,03 m y traseras a -1,17 m. El frente mira hacia +Z.
export const WHEEL_X = 1.15;
export const MIDDLE_WHEEL_Z = -0.03;
const WHEEL_Z = [1.1, MIDDLE_WHEEL_Z, -1.17];
const WHEELBASE = 2.27;

// Manejo: más ágil que el real (que avanza a 4,2 cm/s) para que se pueda recorrer el paisaje.
const MAX_SPEED = 3;
const REVERSE_SPEED = 1.5;
const ACCEL = 1.6;
const BRAKE = 4;
const DRAG = 1.5;
const TURN_RATE = THREE.MathUtils.degToRad(40);
const BODY_RADIUS = 1.35; // dos círculos cubren el chasis para chocar con rocas grandes
const BODY_OFFSETS = [0.75, -0.75];

// Piezas del modelo que son cámaras (nombre del nodo → qué es).
const CAMERA_DESCRIPTIONS = {
  Mastcam_Z_cams: 'Mastcam-Z: par de cámaras con zoom en la cabeza del mástil',
  NavCams: 'Navcams: cámaras de navegación en la cabeza del mástil',
  lens: 'Óptica de SuperCam (cámara RMI) en la cabeza del mástil',
  hazcams_front: 'Hazcams delanteras: cámaras para evitar obstáculos',
  hazcams_rear: 'Hazcams traseras',
  WATSON: 'WATSON: cámara de primeros planos en la torreta del brazo',
  Up_Look_Camera: 'Cámara del descenso que mira hacia arriba',
  Down_Look_Camera: 'Cámara del descenso que mira hacia abajo',
};
const CAMERA_NAME = /cam|camera|watson|lens/i;
const NOT_A_CAMERA = /cover|wiring/i; // tapas y cables de las cámaras

const tmp = { x: 0, z: 0 };

export async function loadRover(url, envMap) {
  const draco = new DRACOLoader().setDecoderPath('/draco/');
  const loader = new GLTFLoader().setDRACOLoader(draco);
  const gltf = await loader.loadAsync(url);
  draco.dispose();
  const model = gltf.scene;

  // Mástil desplegado: la animación del modelo lo levanta entre los 2,5 y los 12,5 s.
  const mixer = new THREE.AnimationMixer(model);
  for (const name of ['CylinderAction', 'topAction']) {
    const clip = THREE.AnimationClip.findByName(gltf.animations, name);
    if (clip) mixer.clipAction(clip).play();
  }
  mixer.setTime(5);
  model.updateMatrixWorld(true);

  model.traverse((obj) => {
    if (!obj.isMesh) return;
    obj.castShadow = true;
    obj.receiveShadow = true;
    for (const material of Array.isArray(obj.material) ? obj.material : [obj.material]) {
      // El vidrio con "transmission" obliga a renderizar la escena dos veces: vidrio simple.
      if (material.transmission > 0) {
        material.transmission = 0;
        material.transparent = true;
        material.opacity = 0.35;
        material.depthWrite = false;
      }
      if ('envMap' in material) {
        material.envMap = envMap;
        material.envMapIntensity = 0.9;
      }
      material.needsUpdate = true;
    }
  });

  // Cámaras: nodos cuyo nombre las identifica (sin repetir las piezas internas de una misma cámara).
  const cameraParts = [];
  model.traverse((obj) => {
    if (!CAMERA_NAME.test(obj.name) || NOT_A_CAMERA.test(obj.name)) return;
    for (let parent = obj.parent; parent; parent = parent.parent) {
      if (cameraParts.some((part) => part.object === parent)) return;
    }
    cameraParts.push({ name: obj.name, description: CAMERA_DESCRIPTIONS[obj.name] ?? 'Cámara', object: obj });
  });

  return new Rover(model, cameraParts);
}

class Rover {
  constructor(model, cameraParts) {
    this.object = new THREE.Group();
    this.object.name = 'Perseverance';
    this.object.add(model);
    this.model = model;
    this.cameraParts = cameraParts;
    this.limit = 118; // borde de la zona transitable (lo ajusta cada mapa)
    this.size = new THREE.Box3().setFromObject(model).getSize(new THREE.Vector3());

    this.x = 0;
    this.z = 0;
    this.heading = Math.PI; // 0 = mirando a +Z; π = hacia -Z (la vista inicial)
    this.speed = 0;
    this.y = 0;
    this.pitch = 0;
    this.roll = 0;
    this.moving = false;
    this.atLimit = false;
  }

  // Reflejos del metal según el cielo y el suelo de cada mapa.
  setEnvironment(envMap) {
    this.model.traverse((obj) => {
      if (!obj.isMesh) return;
      for (const material of Array.isArray(obj.material) ? obj.material : [obj.material]) {
        if (!('envMap' in material)) continue;
        material.envMap = envMap;
        material.needsUpdate = true;
      }
    });
  }

  // Punto del mundo a partir de coordenadas del rover (lx hacia su izquierda, lz hacia adelante).
  toWorld(lx, lz, target) {
    const c = Math.cos(this.heading);
    const s = Math.sin(this.heading);
    target.x = this.x + lx * c + lz * s;
    target.z = this.z - lx * s + lz * c;
    return target;
  }

  place(x, z, heading, ground) {
    this.x = x;
    this.z = z;
    this.heading = heading;
    this.speed = 0;
    this.settle(ground, 1);
    this.updateObject();
  }

  // Altura de las seis ruedas → altura, cabeceo y balanceo del chasis (como el rocker-bogie).
  settle(ground, blend) {
    let left = 0;
    let right = 0;
    let front = 0;
    let rear = 0;
    for (const lz of WHEEL_Z) {
      this.toWorld(WHEEL_X, lz, tmp);
      const hl = ground(tmp.x, tmp.z);
      this.toWorld(-WHEEL_X, lz, tmp);
      const hr = ground(tmp.x, tmp.z);
      left += hl;
      right += hr;
      if (lz > 0.5) front += hl + hr;
      else if (lz < -0.5) rear += hl + hr;
    }
    const y = (left + right) / 6;
    const pitch = -Math.atan2((front - rear) / 2, WHEELBASE);
    const roll = Math.atan2((left - right) / 3, 2 * WHEEL_X);
    this.y += (y - this.y) * blend;
    this.pitch += (pitch - this.pitch) * blend;
    this.roll += (roll - this.roll) * blend;
  }

  step(dt, input, rocks, ground) {
    const throttle = (input.forward ? 1 : 0) - (input.back ? 1 : 0);
    const steer = (input.left ? 1 : 0) - (input.right ? 1 : 0);

    if (throttle !== 0) {
      const braking = this.speed !== 0 && Math.sign(throttle) !== Math.sign(this.speed);
      this.speed += throttle * (braking ? BRAKE : ACCEL) * dt;
    } else {
      const drop = DRAG * dt;
      this.speed = Math.abs(this.speed) <= drop ? 0 : this.speed - Math.sign(this.speed) * drop;
    }
    this.speed = THREE.MathUtils.clamp(this.speed, -REVERSE_SPEED, MAX_SPEED);
    this.heading += steer * TURN_RATE * dt; // gira en el lugar, como el rover real
    this.x += Math.sin(this.heading) * this.speed * dt;
    this.z += Math.cos(this.heading) * this.speed * dt;

    // Rocas grandes: el rover choca y se detiene.
    for (const offset of BODY_OFFSETS) {
      this.toWorld(0, offset, tmp);
      const push = rocks.collide(tmp.x, tmp.z, BODY_RADIUS);
      if (push) {
        this.x += push.x;
        this.z += push.z;
        this.speed = 0;
      }
    }

    // Borde de la zona transitable.
    this.atLimit = Math.abs(this.x) > this.limit || Math.abs(this.z) > this.limit;
    if (this.atLimit) {
      this.x = THREE.MathUtils.clamp(this.x, -this.limit, this.limit);
      this.z = THREE.MathUtils.clamp(this.z, -this.limit, this.limit);
      this.speed = 0;
    }

    this.settle(ground, 1 - Math.exp(-dt / 0.12));
    this.moving = this.speed !== 0 || steer !== 0;
  }

  updateObject() {
    this.object.position.set(this.x, this.y, this.z);
    this.object.rotation.set(this.pitch, this.heading, this.roll, 'YXZ');
  }
}
