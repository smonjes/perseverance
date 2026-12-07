# Plan de ejecución — Perseverance

Descripción del proyecto: [perseverance.md](perseverance.md).

## Pedido 1 · Paisaje de Marte ✔ completado

### Paso 0 — Instalar Node.js
- `winget install OpenJS.NodeJS.LTS --accept-source-agreements --accept-package-agreements`
- Agregar `C:\Program Files\nodejs` al PATH de la sesión actual.

### Paso 1 — Proyecto mínimo y servidor (algo visible en menos de 2 minutos)
Archivos escritos a mano (más rápido que `create-vite`):
- `package.json`: scripts `dev` (`vite`), `build`, `check` (`node scripts/check.mjs`); deps `three`, `vite`; devDep `playwright-core`.
- `index.html`, `src/main.js`, `src/style.css`, `.gitignore` (`node_modules`, `dist`, `screenshots`).
- `npm install` y `npm run dev` en segundo plano → http://localhost:5173.

Primera versión de la escena:
- **Terreno**: dunas generadas por ruido (`ImprovedNoise`), coloreadas por vértice en tonos óxido y caramelo.
- **Rocas**: `IcosahedronGeometry` deformada por ruido, en `InstancedMesh`, apoyadas sobre el terreno.
- **Cielo**: domo con shader propio, degradé caramelo, halo azulado alrededor del sol y bruma en el horizonte.
- **Sol**: `DirectionalLight` cálida y baja, sombras suavizadas, `HemisphereLight` de relleno, disco solar.
- **Lunas**: Fobos y Deimos como mallas irregulares en el cielo.
- Niebla color polvo, `ACESFilmicToneMapping`, salida sRGB.
- `window.__sceneReady = true` tras los primeros frames.

### Paso 2 — `npm run check` (`scripts/check.mjs`)
- Si http://localhost:5173 no responde, levanta Vite por programa en otro puerto y lo cierra al final.
- Chrome instalado, invisible: `chromium.launch({ channel: 'chrome', headless: true, args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] })`.
- Registra errores/avisos de `console`, `pageerror` y `requestfailed`.
- Espera `__sceneReady` y guarda la captura (1600×900).
- Lista errores y avisos; termina con código 1 si hay errores.

### Paso 3 — Mejoras (máximo 3 rondas)
Cada ronda: mejora → `npm run check` → revisar captura y consola → corregir.
- **Ronda 1**: posprocesado (bloom y tone mapping), partículas de polvo, ondulitas de viento en la arena, cámara sobre una cresta con deriva lenta. Se adelantó acá el horizonte con la mesa y el borde del cráter.
- **Ronda 2**: rocas más visibles, disco solar nítido, lunas más cálidas, viñeta, grano y variación de color en el suelo.
- **Ronda 3**: polvo fuera del cielo, Deimos más grande y borde del cráter con macizos de distinta altura.

Notas de ejecución:
- En three r187 `PCFSoftShadowMap` y `Clock` están deprecados: se usa `PCFShadowMap` con `shadow.radius` para las sombras suaves.
- Los colores del cielo y la bruma se eligen como se verán en pantalla (`displayColor` compensa el tone mapping).

## Pedido 2 · El rover ✔ completado

### Paso 1 — Traer el modelo oficial
- Descargar el GLB de [NASA-3D-Resources](https://github.com/nasa/NASA-3D-Resources) y revisarlo antes de usarlo: está en metros, mira hacia +Z, usa compresión Draco, ~200 mil triángulos y 23 animaciones.
- Copiarlo a `public/models/` y el decodificador Draco de three.js a `public/draco/`.
- Desplegar el mástil con la animación del propio modelo (`CylinderAction` y `topAction`, congeladas en t = 5 s).
- Simplificar el vidrio con `transmission` (obliga a renderizar la escena dos veces) y darle al metal un mapa de entorno con el cielo.

### Paso 2 — Terreno para manejar
- Reemplazar la malla polar (cubría solo la vista inicial) por un núcleo de 256 × 256 m con vértices cada 0,5 m, rodeado de anillos cada vez más anchos hasta el horizonte, en una sola malla sin costuras.
- Rocas alrededor de todo el punto de partida, con colisiones: las grandes frenan al rover y las chicas se trepan.
- Lunas fijas en el cielo, para que no se desplacen al manejar.

### Paso 3 — Manejo, huellas y cámara
- Física a 120 pasos por segundo; el teclado (WASD o flechas) se aplica en el instante exacto de cada pulsación.
- Altura, cabeceo y balanceo del chasis a partir de las seis ruedas.
- Huellas como cintas sobre el suelo, con surco, grousers en chevrón y bordes de arena levantada.
- Cámara que sigue al rover, con giro alrededor (mouse) y zoom (rueda); las sombras acompañan al rover.
- Listar en la consola las piezas que son cámaras y dejarlas en `window.__perseverance.cameras`.

### Paso 4 — Verificación (máximo 3 rondas)
- `npm run check` ahora maneja el rover en S (W, A, D), guarda capturas de inicio y final, mide lo recorrido y lista los mensajes de la consola.
- **Ronda 1**: rover, manejo, huellas y cámaras funcionando; aparece un error de Vite (dependencias reempaquetadas con el servidor ya encendido).
- **Ronda 2**: polvo más sutil y Deimos más redondeada; el error de Vite se repite.
- **Ronda 3**: `vite.config.js` con las dependencias explícitas y servidor reiniciado limpio: sin errores.

## Pedido 3 · Pantalla de bienvenida y menú ✔ completado

### Paso 1 — Bienvenida
- Es lo primero que aparece al abrir el proyecto: el título sobre el paisaje en vivo (la toma de la cresta, con el rover esperando) y «Presioná cualquier tecla para continuar» (también sirve un clic).
- El paisaje se genera después de que la bienvenida ya se ve, y aparece de a poco detrás del título.

### Paso 2 — Menú
- Selector de mapa: «Mapa 1 · Marte · Cráter Jezero». La lista está en `src/maps.js`; con un solo mapa, las flechas quedan atenuadas.
- Volumen: control en 0, deshabilitado, con la leyenda «Apagado» (sin sonido por ahora).
- Botón «Iniciar simulación con rover». Si el rover todavía está cargando, la simulación arranca sola apenas esté listo.
- Teclado: ↑ ↓ elegir, ← → cambiar de mapa, Enter iniciar. Mientras el menú está abierto, WASD no mueve el rover.

### Paso 3 — Inicio de la simulación
- La cámara viaja (1,8 s, con reloj real) desde la toma de la bienvenida hasta quedar detrás del rover; recién ahí se habilitan el manejo y las indicaciones en pantalla.

### Paso 4 — Verificación (3 rondas)
- `npm run check` recorre el flujo como lo haría una persona: captura de la bienvenida, una tecla, captura del menú (y lee el mapa, el volumen y el texto del botón), clic en «Iniciar simulación con rover», captura del inicio, manejo y captura final.
- **Ronda 1**: el flujo completo funciona. Pendientes: el panel del menú no llegaba a verse en la captura (aparece con una transición y cada cuadro tarda) y el aviso de la bienvenida pisaba al rover. Un diagnóstico aparte confirmó que soltar W frena bien (6,2 m con 2 s de W, lo que da la física).
- **Ronda 2**: menú a la izquierda y toma de la bienvenida más alejada; el check espera a que el panel termine de aparecer y avisa si la página se recarga.
- **Ronda 3**: el aviso va debajo del subtítulo y el rover entra entero en cuadro. Sin errores.

Notas de ejecución:
- En la primera carga después de editar archivos, el servidor de Vite recarga la página y cancela una petición; el check lo muestra como aviso porque no es un error de la escena.

## Archivos clave
- `package.json`, `vite.config.js`, `index.html`
- `src/main.js` y los módulos de `src/` (paisaje, rover, huellas, cámara, teclado, bienvenida y menú)
- `public/models/perseverance.glb`, `public/draco/`
- `scripts/check.mjs`
