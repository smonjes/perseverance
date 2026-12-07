// Teclado: WASD (o flechas). Cada pulsación guarda su instante, y la simulación la aplica en ese
// momento exacto aunque los cuadros lleguen espaciados (en una PC lenta un toque corto no se pierde).
// Empieza apagado: mientras está el menú, las teclas no mueven el rover.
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
  let enabled = false;

  window.addEventListener('keydown', (e) => {
    if (!enabled || !CODES.has(e.code)) return;
    e.preventDefault();
    // También las repeticiones: si la tecla ya venía apretada al habilitar el manejo, cuenta igual.
    queue.push({ code: e.code, down: true, time: e.timeStamp });
  });
  window.addEventListener('keyup', (e) => {
    if (enabled && CODES.has(e.code)) queue.push({ code: e.code, down: false, time: e.timeStamp });
  });
  window.addEventListener('blur', () => {
    queue.length = 0;
    down.clear();
  });

  return {
    setEnabled(value) {
      enabled = value;
      queue.length = 0;
      down.clear();
    },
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
