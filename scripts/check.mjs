// npm run check
// Abre la escena en Chrome invisible (el Chrome instalado, con un perfil temporal: no se descarga
// ningún navegador), guarda capturas y lista los errores, avisos y mensajes de la consola.
// Si la escena tiene el rover, lo maneja unos segundos con el teclado (W, A, D) y guarda una
// segunda captura con las huellas. Termina con código 1 si hay errores.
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
const SHOT_START = path.join(ROOT, 'screenshots', 'check-inicio.png');
const SHOT_FINAL = path.join(ROOT, 'screenshots', 'check.png');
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
  let browser = null;
  let readySeconds = null;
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
      errors.push(`petición fallida: ${req.url()} (${req.failure()?.errorText ?? 'sin detalle'})`);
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
    await mkdir(path.dirname(SHOT_FINAL), { recursive: true });
    await page.screenshot({ path: SHOT_START });

    if (await page.evaluate(() => Boolean(window.__perseverance?.rover))) {
      drive = await driveRover(page);
      if (drive.distance < 1) errors.push(`el rover no se movió con el teclado (${drive.distance.toFixed(2)} m)`);
      if (drive.points === 0) errors.push('el rover no dejó huellas');
    }
    await page.screenshot({ path: SHOT_FINAL });
  } finally {
    await browser?.close();
    await server?.close();
  }

  console.log('\nPerseverance · npm run check');
  console.log(`  URL       ${url}`);
  console.log(`  Escena    ${readySeconds === null ? 'no llegó a estar lista' : `lista en ${readySeconds.toFixed(1)} s`}`);
  console.log(`  Capturas  ${path.relative(ROOT, SHOT_START)} (inicio) · ${path.relative(ROOT, SHOT_FINAL)} (final)`);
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
