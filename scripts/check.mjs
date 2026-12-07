// npm run check
// Abre la escena en Chrome invisible (el Chrome instalado, con un perfil temporal: no se descarga
// ningún navegador), recorre la bienvenida y el menú, maneja el rover unos segundos con el
// teclado (W, A, D) y guarda capturas de cada paso. Lista los errores, avisos y mensajes de la
// consola. Termina con código 1 si hay errores.
//
// Usa el servidor de desarrollo si está corriendo (http://localhost:5173, o la URL en CHECK_URL);
// si no, levanta uno temporal y lo cierra al terminar.

import { mkdir } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';
import { createServer } from 'vite';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DEV_URL = process.env.CHECK_URL || 'http://localhost:5173/';
const FALLBACK_PORT = 5199;
const SHOTS_DIR = path.join(ROOT, 'screenshots');
const SHOT = {
  welcome: path.join(SHOTS_DIR, 'check-bienvenida.png'),
  menu: (mapId) => path.join(SHOTS_DIR, `check-menu-${mapId}.png`),
  start: path.join(SHOTS_DIR, 'check-inicio.png'),
  final: path.join(SHOTS_DIR, 'check.png'),
};
// Mapa en el que se maneja (número del menú). Por defecto, el último: el más nuevo.
const DRIVE_MAP = Number(process.env.CHECK_MAP) || null;
const START_LABEL = 'Iniciar simulación con rover';
const VIEWPORT = { width: 1600, height: 900 };
const READY_TIMEOUT_MS = 90_000;
const SETTLE_MS = 1500;

// Avisos del renderizado por software (SwiftShader) al tomar la captura: no vienen del código de la escena.
const IGNORED = [/GPU stall due to ReadPixels/i];

async function isUp(url) {
  // Temporizador propio que se cancela al responder: un AbortSignal.timeout que se dispara
  // después de terminada la petición puede tirar abajo el proceso.
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 2000);
  try {
    const res = await fetch(url, { signal: controller.signal });
    await res.body?.cancel();
    return res.ok;
  } catch {
    return false;
  } finally {
    clearTimeout(timer);
  }
}

async function startTemporaryServer() {
  const server = await createServer({
    root: ROOT,
    logLevel: 'error',
    clearScreen: false,
    server: { port: FALLBACK_PORT },
  });
  await server.listen();
  return server;
}

function printList(title, items) {
  console.log(`\n${title} (${items.length})`);
  if (items.length === 0) console.log('  ninguno');
  for (const item of items) console.log(`  - ${item.replace(/\n/g, '\n    ')}`);
}

const screenOf = (page) => page.evaluate(() => document.body.dataset.screen);

// Mapa elegido en el menú (lo que muestra el selector) y espera a que el fondo ya lo muestre.
async function currentMap(page) {
  const map = await page.evaluate(() => {
    const text = (id) => document.getElementById(id)?.textContent.trim();
    return {
      id: document.getElementById('map-picker').dataset.map,
      label: [text('map-number'), text('map-name'), text('map-place')].join(' · '),
    };
  });
  await page.waitForSelector(`body[data-map="${map.id}"]`, { timeout: 90_000 });
  return map;
}

// Bienvenida → una tecla → menú (recorre todos los mapas con →) → «Iniciar simulación con rover».
async function walkMenu(page, shots) {
  await page.screenshot({ path: SHOT.welcome });
  shots.push(SHOT.welcome);
  await page.keyboard.press('Space');
  await page.waitForSelector('body[data-screen="menu"]', { timeout: 10_000 });
  // Espera a que el panel termine de aparecer (con renderizado por software cada cuadro tarda).
  await page.waitForFunction(() => getComputedStyle(document.querySelector('.intro-menu')).opacity === '1', null, {
    timeout: 20_000,
  });

  const count = Number(await page.getAttribute('#map-picker', 'data-count')) || 1;
  const maps = [];
  for (let i = 0; i < count; i++) {
    if (i > 0) await page.keyboard.press('ArrowRight');
    const map = await currentMap(page);
    await page.waitForTimeout(1200); // que el fondo termine de asentarse
    await page.screenshot({ path: SHOT.menu(map.id) });
    shots.push(SHOT.menu(map.id));
    maps.push(map);
  }
  // Quedó elegido el último; si se pidió otro, se avanza hasta él.
  const target = Math.min(DRIVE_MAP ?? count, count);
  for (let i = 0; i < target % count; i++) await page.keyboard.press('ArrowRight');
  const chosen = await currentMap(page);

  const details = await page.evaluate(() => {
    const volume = document.getElementById('volume');
    return {
      volume: volume ? `${volume.value} (${volume.disabled ? 'apagado' : 'activo'})` : 'no está',
      button: document.getElementById('start')?.textContent.trim(),
    };
  });
  await page.getByRole('button', { name: START_LABEL }).click();
  await page.waitForSelector('body[data-screen="simulation"]', { timeout: 30_000 });
  await page.waitForTimeout(2600); // la cámara viaja hasta quedar detrás del rover
  await page.screenshot({ path: SHOT.start });
  shots.push(SHOT.start);
  return { maps, chosen, ...details };
}

// Maneja el rover en S (adelante, izquierda, derecha, adelante) y mide cuánto avanzó.
async function driveRover(page) {
  const read = () =>
    page.evaluate(() => {
      const { rover, tracks } = window.__perseverance;
      return { x: rover.x, z: rover.z, points: tracks.points() };
    });
  const before = await read();
  await page.keyboard.down('KeyW');
  await page.waitForTimeout(1800);
  await page.keyboard.down('KeyA');
  await page.waitForTimeout(900);
  await page.keyboard.up('KeyA');
  await page.keyboard.down('KeyD');
  await page.waitForTimeout(900);
  await page.keyboard.up('KeyD');
  await page.waitForTimeout(1800);
  await page.keyboard.up('KeyW');
  await page.waitForTimeout(2500); // frena y la cámara se acomoda
  const after = await read();
  return { distance: Math.hypot(after.x - before.x, after.z - before.z), points: after.points };
}

async function main() {
  let server = null;
  let url = DEV_URL;
  if (!(await isUp(DEV_URL))) {
    server = await startTemporaryServer();
    url = server.resolvedUrls.local[0];
    console.log(`No hay servidor en ${DEV_URL}: levanté uno temporal en ${url}`);
  }

  const errors = [];
  const warnings = [];
  const messages = [];
  const shots = [];
  let browser = null;
  let readySeconds = null;
  let menu = null;
  let drive = null;

  try {
    browser = await chromium.launch({
      channel: 'chrome',
      headless: true,
      args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'],
    });
    const page = await browser.newPage({ viewport: VIEWPORT });

    page.on('console', (msg) => {
      const text = msg.text();
      if (IGNORED.some((re) => re.test(text))) return;
      const { url: source, lineNumber } = msg.location();
      const where = source ? `  (${source.replace(url, '/')}:${lineNumber})` : '';
      const type = msg.type();
      if (type === 'error') errors.push(`console.error: ${text}${where}`);
      else if (type === 'warning') warnings.push(`console.warn: ${text}${where}`);
      else if ((type === 'log' || type === 'info') && !text.startsWith('[vite]')) messages.push(text);
    });
    page.on('pageerror', (err) => {
      const frame = err.stack
        ?.split('\n')
        .find((line) => line.trim().startsWith('at '))
        ?.trim();
      errors.push(`excepción: ${err.message}${frame ? `  (${frame.replace(url, '/')})` : ''}`);
    });
    page.on('requestfailed', (req) => {
      const reason = req.failure()?.errorText ?? 'sin detalle';
      if (req.url().includes('/node_modules/.vite/') && reason === 'net::ERR_ABORTED') {
        // No es un error de la escena: a veces pasa en la primera carga después de editar archivos.
        warnings.push(`el servidor de Vite canceló la carga de una dependencia: ${req.url().split('/').pop()}`);
      } else {
        errors.push(`petición fallida: ${req.url()} (${reason})`);
      }
    });
    let navigations = 0;
    page.on('framenavigated', (frame) => {
      if (frame === page.mainFrame() && ++navigations > 1) warnings.push('la página se recargó durante la prueba');
    });

    const start = Date.now();
    await page.goto(url, { waitUntil: 'load' });
    try {
      await page.waitForFunction(() => window.__sceneReady === true, null, { timeout: READY_TIMEOUT_MS });
      readySeconds = (Date.now() - start) / 1000;
    } catch {
      errors.push(`la escena no marcó window.__sceneReady en ${READY_TIMEOUT_MS / 1000} s`);
    }
    await page.waitForTimeout(SETTLE_MS);
    await mkdir(SHOTS_DIR, { recursive: true });

    if ((await screenOf(page)) === 'welcome') {
      try {
        menu = await walkMenu(page, shots);
        if (menu.button !== START_LABEL) errors.push(`el botón dice «${menu.button}» y no «${START_LABEL}»`);
      } catch (err) {
        errors.push(`bienvenida y menú: ${err.message.split('\n')[0]}`);
      }
    } else {
      await page.screenshot({ path: SHOT.start });
      shots.push(SHOT.start);
    }

    const canDrive = await page.evaluate(
      () => Boolean(window.__perseverance?.rover) && document.body.dataset.screen !== 'welcome' && document.body.dataset.screen !== 'menu',
    );
    if (canDrive) {
      drive = await driveRover(page);
      if (drive.distance < 1) errors.push(`el rover no se movió con el teclado (${drive.distance.toFixed(2)} m)`);
      if (drive.points === 0) errors.push('el rover no dejó huellas');
    }
    await page.screenshot({ path: SHOT.final });
    shots.push(SHOT.final);
  } finally {
    await browser?.close();
    await server?.close();
  }

  console.log('\nPerseverance · npm run check');
  console.log(`  URL       ${url}`);
  console.log(`  Escena    ${readySeconds === null ? 'no llegó a estar lista' : `lista en ${readySeconds.toFixed(1)} s`}`);
  console.log(`  Capturas  ${shots.map((s) => path.relative(ROOT, s)).join(' · ')}`);
  if (menu) {
    console.log(`  Menú      ${menu.maps.length} mapa(s): ${menu.maps.map((m) => m.label).join(' | ')}`);
    console.log(`            volumen ${menu.volume} · botón «${menu.button}»`);
    console.log(`  Manejo en ${menu.chosen.label}`);
  }
  if (drive) {
    console.log(`  Rover     con W, A y D recorrió ${drive.distance.toFixed(1)} m y dejó ${drive.points} puntos de huella`);
  }
  printList('Errores', errors);
  printList('Avisos', warnings);
  printList('Consola de la escena', messages);
  console.log(errors.length === 0 ? '\n✔ Sin errores' : `\n✖ ${errors.length} error(es)`);
  process.exitCode = errors.length === 0 ? 0 : 1;
}

main().catch((err) => {
  console.error(`\n✖ npm run check no pudo completarse: ${err.message}`);
  process.exitCode = 1;
});
