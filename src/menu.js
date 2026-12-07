import { MAPS } from './maps.js';

// Bienvenida → menú → simulación. La pantalla actual vive en <body data-screen>, y el CSS
// muestra u oculta cada parte según ese valor.
export function createMenu({ onStart }) {
  const body = document.body;
  const intro = document.getElementById('intro');
  const picker = document.getElementById('map-picker');
  const arrows = [...picker.querySelectorAll('[data-dir]')];
  const mapNumber = document.getElementById('map-number');
  const mapName = document.getElementById('map-name');
  const mapPlace = document.getElementById('map-place');
  const startButton = document.getElementById('start');
  const startStatus = document.getElementById('start-status');
  const MODIFIERS = new Set(['Shift', 'Control', 'Alt', 'Meta', 'CapsLock']);

  let index = 0;
  let ready = false;
  let pending = false;

  const screen = () => body.dataset.screen;

  function renderMap() {
    const map = MAPS[index];
    mapNumber.textContent = `Mapa ${map.number}`;
    mapName.textContent = map.name;
    mapPlace.textContent = map.place;
    // Con un solo mapa, las flechas quedan atenuadas hasta que haya más.
    for (const arrow of arrows) arrow.disabled = MAPS.length < 2;
  }

  function changeMap(step) {
    if (MAPS.length < 2) return;
    index = (index + step + MAPS.length) % MAPS.length;
    renderMap();
  }

  function openMenu() {
    if (screen() !== 'welcome') return;
    body.dataset.screen = 'menu';
    picker.focus({ preventScroll: true });
  }

  function start() {
    if (screen() !== 'menu') return;
    if (!ready) {
      // Si el rover todavía se está cargando, arranca solo apenas esté listo.
      pending = true;
      startStatus.textContent = 'Cargando el rover…';
      return;
    }
    body.dataset.screen = 'simulation';
    startButton.blur();
    intro.inert = true;
    onStart(MAPS[index]);
  }

  window.addEventListener('keydown', (e) => {
    if (screen() === 'welcome') {
      // "Cualquier tecla", salvo los modificadores solos y los atajos del navegador.
      if (e.repeat || MODIFIERS.has(e.key) || e.ctrlKey || e.metaKey || e.altKey) return;
      openMenu();
      return;
    }
    if (screen() !== 'menu') return;

    const items = [picker, startButton];
    const at = items.indexOf(document.activeElement);
    const focusAt = (i) => items[Math.max(0, Math.min(items.length - 1, i))].focus();
    const onPicker = document.activeElement === picker;
    switch (e.code) {
      case 'ArrowDown':
      case 'KeyS':
        e.preventDefault();
        focusAt(at + 1);
        break;
      case 'ArrowUp':
      case 'KeyW':
        e.preventDefault();
        focusAt(at - 1);
        break;
      case 'ArrowLeft':
      case 'KeyA':
        if (onPicker) changeMap(-1);
        break;
      case 'ArrowRight':
      case 'KeyD':
        if (onPicker) changeMap(1);
        break;
      case 'Enter':
        // En el botón, Enter ya lo activa el navegador; desde el selector de mapa también inicia.
        if (onPicker && !e.repeat) {
          e.preventDefault();
          start();
        }
        break;
      default:
    }
  });

  intro.addEventListener('pointerdown', () => {
    if (screen() === 'welcome') openMenu();
  });
  for (const arrow of arrows) arrow.addEventListener('click', () => changeMap(Number(arrow.dataset.dir)));
  startButton.addEventListener('click', start);
  renderMap();

  return {
    // Mensaje debajo del botón (por ejemplo, si algo no se pudo cargar).
    setStatus(text) {
      startStatus.textContent = text;
    },
    // El rover terminó de cargar: el botón ya puede iniciar la simulación.
    setReady() {
      ready = true;
      startStatus.textContent = '';
      if (pending) {
        pending = false;
        start();
      }
    },
  };
}
