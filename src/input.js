// Teclado: WASD (o flechas). Cada pulsación guarda su instante, y la simulación la aplica en ese
// momento exacto aunque los cuadros lleguen espaciados (en una PC lenta un toque corto no se pierde).
const BINDINGS = {
  forward: ['KeyW', 'ArrowUp'],
  back: ['KeyS', 'ArrowDown'],
  left: ['KeyA', 'ArrowLeft'],
  right: ['KeyD', 'ArrowRight'],
};
const CODES = new Set(Object.values(BINDINGS).flat());

export function createInput() {
  const queue = [];
  const down = new Set();
  const state = { forward: false, back: false, left: false, right: false };

  window.addEventListener('keydown', (e) => {
    if (!CODES.has(e.code)) return;
    e.preventDefault();
    if (!e.repeat) queue.push({ code: e.code, down: true, time: e.timeStamp });
  });
  window.addEventListener('keyup', (e) => {
    if (CODES.has(e.code)) queue.push({ code: e.code, down: false, time: e.timeStamp });
  });
  window.addEventListener('blur', () => {
    queue.length = 0;
    down.clear();
  });

  return {
    // Estado de las teclas en el instante `time` (ms, el mismo reloj que performance.now()).
    at(time) {
      while (queue.length > 0 && queue[0].time <= time) {
        const event = queue.shift();
        if (event.down) down.add(event.code);
        else down.delete(event.code);
      }
      for (const [action, codes] of Object.entries(BINDINGS)) state[action] = codes.some((code) => down.has(code));
      return state;
    },
  };
}
