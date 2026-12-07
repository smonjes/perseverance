import * as THREE from 'three';
import { terrainHeight } from './terrain.js';

const DEFAULT_YAW = -0.12; // apenas a la izquierda de la estela del rover
const DEFAULT_ELEVATION = 0.175; // ~10° por encima del rover

// Cámara que sigue al rover desde atrás. Arrastrar con el mouse la hace girar alrededor;
// la rueda acerca y aleja. Al manejar, vuelve sola detrás del rover.
export class ChaseCamera {
  constructor(camera, dom) {
    this.camera = camera;
    this.distance = 9.2;
    this.yawOffset = DEFAULT_YAW;
    this.elevation = DEFAULT_ELEVATION;
    this.lastInteraction = -Infinity;
    this.position = new THREE.Vector3();
    this.look = new THREE.Vector3();
    this.desired = new THREE.Vector3();
    this.lookDesired = new THREE.Vector3();

    let dragging = false;
    let lastX = 0;
    let lastY = 0;
    dom.addEventListener('pointerdown', (e) => {
      dragging = true;
      lastX = e.clientX;
      lastY = e.clientY;
      dom.setPointerCapture(e.pointerId);
    });
    dom.addEventListener('pointermove', (e) => {
      if (!dragging) return;
      this.yawOffset -= (e.clientX - lastX) * 0.006;
      this.elevation = THREE.MathUtils.clamp(this.elevation + (e.clientY - lastY) * 0.004, -0.02, 1.25);
      lastX = e.clientX;
      lastY = e.clientY;
      this.lastInteraction = performance.now();
    });
    const stop = () => {
      dragging = false;
    };
    dom.addEventListener('pointerup', stop);
    dom.addEventListener('pointercancel', stop);
    dom.addEventListener(
      'wheel',
      (e) => {
        this.distance = THREE.MathUtils.clamp(this.distance * (e.deltaY > 0 ? 1.1 : 1 / 1.1), 4, 40);
        this.lastInteraction = performance.now();
      },
      { passive: true },
    );
    this.isDragging = () => dragging;
  }

  computeDesired(rover) {
    const yaw = rover.heading + Math.PI + this.yawOffset;
    const flat = Math.cos(this.elevation) * this.distance;
    this.desired.set(
      rover.x + Math.sin(yaw) * flat,
      rover.y + 1.4 + Math.sin(this.elevation) * this.distance,
      rover.z + Math.cos(yaw) * flat,
    );
    // Mira un poco más allá del rover y por encima: deja aire para el cielo.
    this.lookDesired.set(rover.x - Math.sin(yaw) * 4, rover.y + 2.4, rover.z - Math.cos(yaw) * 4);
  }

  apply() {
    const floor = terrainHeight(this.position.x, this.position.z) + 0.7;
    if (this.position.y < floor) this.position.y = floor;
    this.camera.position.copy(this.position);
    this.camera.lookAt(this.look);
    this.camera.updateMatrixWorld();
  }

  snap(rover) {
    this.computeDesired(rover);
    this.position.copy(this.desired);
    this.look.copy(this.lookDesired);
    this.apply();
  }

  // Viaje suave desde donde esté la cámara ahora hasta quedar detrás del rover.
  // Usa el reloj real, así dura lo mismo aunque los cuadros vengan lentos.
  beginTransition(durationMs = 1800) {
    const from = this.camera.position.clone();
    const direction = this.camera.getWorldDirection(new THREE.Vector3());
    this.transition = {
      start: performance.now(),
      duration: durationMs,
      fromPosition: from,
      fromLook: from.clone().addScaledVector(direction, 20),
    };
  }

  update(dt, rover) {
    const idle = !this.isDragging() && performance.now() - this.lastInteraction > 2500;
    if (idle && Math.abs(rover.speed) > 0.3) {
      // Vuelve detrás del rover por el camino más corto.
      const delta = Math.atan2(Math.sin(DEFAULT_YAW - this.yawOffset), Math.cos(DEFAULT_YAW - this.yawOffset));
      this.yawOffset += delta * (1 - Math.exp(-dt * 0.8));
    }
    this.computeDesired(rover);
    if (this.transition) {
      const { start, duration, fromPosition, fromLook } = this.transition;
      const t = Math.min(1, (performance.now() - start) / duration);
      const k = t * t * t * (t * (t * 6 - 15) + 10); // arranque y llegada suaves
      this.position.lerpVectors(fromPosition, this.desired, k);
      this.look.lerpVectors(fromLook, this.lookDesired, k);
      if (t >= 1) this.transition = null;
    } else {
      this.position.lerp(this.desired, 1 - Math.exp(-dt * 5));
      this.look.lerp(this.lookDesired, 1 - Math.exp(-dt * 8));
    }
    this.apply();
  }
}
