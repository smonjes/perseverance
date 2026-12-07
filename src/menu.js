import { MAPS } from './maps.js';

// Bienvenida → menú → simulación. La pantalla actual vive en <body data-screen>, y el CSS
// muestra u oculta cada parte según ese valor.
// onSelect(map): se eligió otro mapa en el menú (el fondo pasa a mostrarlo).
// onStart(map): «Iniciar simulación con rover».
export function createMenu({ onStart, onSelect }) {
  const body = document.body;
  const intro = document.getElementById('intro');
  const picker = document.getElementById('map-picker');
  const arrows = [...picker.querySelectorAll('[data-dir]')];
  const mapNumber = document.getElementById('map-number');
  const mapName = document.getElementById('map-name');
  const mapPlace = document.getElementById('map-place');
  const tagline = document.querySelector('.intro-sub');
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
    tagline.textContent = map.tagline;
    picker.dataset.map = map.id;
    picker.dataset.count = String(MAPS.length);
    // Con un solo mapa, las flechas quedan atenuadas.
    for (const arrow of arrows) arrow.disabled = MAPS.length < 2;
  }

  function changeMap(step) {
    if (MAPS.length < 2) return;
    index = (index + step + MAPS.length) % MAPS.length;
    renderMap();
    onSelect?.(MAPS[index]);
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
    const onButton = document.activeElement === startButton;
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
      // ← → cambian de mapa estén donde estén en el menú (es el único control horizontal).
      case 'ArrowLeft':
      case 'KeyA':
        if (!e.repeat) changeMap(-1);
        break;
      case 'ArrowRight':
      case 'KeyD':
        if (!e.repeat) changeMap(1);
        break;
      case 'Enter':
        // En el botón, Enter ya lo activa el navegador; desde cualquier otro lugar también inicia.
        if (!onButton && !e.repeat) {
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
  for (const arrow of arrows) {
    arrow.addEventListener('click', () => {
      changeMap(Number(arrow.dataset.dir));
      picker.focus({ preventScroll: true }); // así las flechas del teclado siguen funcionando
    });
  }
  startButton.addEventListener('click', start);
  renderMap();

  return {
    // Mensaje debajo del botón (preparando un mapa, o si algo no se pudo cargar).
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
