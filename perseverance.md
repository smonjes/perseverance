# Perseverance

Escena 3D en tiempo real con aspecto cinematográfico, hecha con **Vite** y **Three.js**, que se ve en el navegador. Sobre dos mapas (**Marte** y **la Luna**) se maneja el rover **Perseverance**, con el modelo 3D oficial de la NASA en tamaño real. Al abrirlo aparece una pantalla de bienvenida con un menú para elegir el mapa e iniciar la simulación.

## Qué incluye

### Pedido 1 · El paisaje
Una vista a ras de suelo de la superficie marciana al atardecer, con:

- **Dunas** con crestas sinuosas, caras de avalancha y ondulitas de viento.
- **Rocas** angulosas en los valles y la llanura, y un afloramiento sobre la ladera iluminada.
- **Cielo** caramelo con polvo en suspensión, más espeso hacia el horizonte, donde asoman una mesa y el borde del cráter.
- **Sol de tarde**: bajo en el cielo, con luz cálida y sombras largas y suaves.
- **Las dos lunas de Marte**: Fobos y Deimos.
- Acabado de película: tone mapping ACES, resplandor (bloom), viñeta y grano.

### Pedido 2 · El rover
- **Modelo oficial de la NASA** ([NASA-3D-Resources](https://github.com/nasa/NASA-3D-Resources)) a escala real: 2,70 × 3,11 × 2,23 m, con el mástil desplegado.
- **Manejo con el teclado**: el rover sigue el relieve con sus seis ruedas, trepa las rocas chicas y choca con las grandes.
- **Huellas** de las ruedas sobre la arena, con el dibujo de los grousers.
- **Cámara que lo sigue** desde atrás; se puede girar alrededor y acercar.
- **Cámaras del rover identificadas**: se listan en la consola al cargar y quedan en `window.__perseverance.cameras` para usarlas más adelante (Mastcam-Z, Navcams, SuperCam, Hazcams delanteras y traseras, WATSON y las dos cámaras del descenso).

### Pedido 3 · Bienvenida y menú
- **Pantalla de bienvenida**: es lo primero que aparece al abrir el proyecto, sobre el paisaje en vivo y con el rover esperando. Pide presionar cualquier tecla (o hacer clic) para continuar.
- **Menú de inicio**:
  - **Mapa**: selector de mapas; el fondo muestra en vivo el mapa elegido. Mapa 1: Marte (Cráter Jezero). Mapa 2: la Luna (ver Pedido 4).
  - **Volumen**: apagado por ahora (todavía no hay sonido).
  - **Iniciar simulación con rover**: la cámara viaja hasta quedar detrás del rover y se habilita el manejo.

### Pedido 4 · Mapa 2: la Luna
Un lugar real: el **valle Taurus-Littrow** (20,19° N · 30,77° E), donde alunizó el **Apolo 17** en diciembre de 1972, la última visita humana a la Luna.

- **Los macizos que encierran el valle**, en su lugar: Macizo Sur, Macizo Norte, Colinas Esculpidas, Montaña Familia y Montaña del Oso. El valle se abre hacia el oeste, con el escarpe Lee-Lincoln.
- **El "manto claro"**: la avalancha de material claro que bajó del Macizo Sur.
- **Suelo**: regolito gris, cráteres de 1 m a 700 m (con halos claros en los frescos y rocas angulosas en sus bordes) y la curvatura lunar: el horizonte está a ~2,5 km.
- **Sin atmósfera**: cielo negro con estrellas, el Sol como un disco blanco nítido y sombras negras y definidas.
- **El Sol de la mañana** a 16° sobre el este, como en la primera caminata del Apolo 17, y **la Tierra** al oeste-suroeste, en fase, con océanos, nubes y luces de ciudades en su lado de noche.

## Controles

**En la bienvenida y el menú**

| Tecla o acción | Qué hace |
|---|---|
| Cualquier tecla o clic | Pasar de la bienvenida al menú |
| ↑ / ↓ | Elegir una opción |
| ← / → | Cambiar de mapa (el fondo pasa a mostrarlo) |
| Enter | Iniciar la simulación |

**Manejando el rover**

| Tecla o acción | Qué hace |
|---|---|
| W / S (o ↑ ↓) | Avanzar / retroceder |
| A / D (o ← →) | Girar (también en el lugar) |
| Arrastrar con el mouse | Mirar alrededor del rover |
| Rueda del mouse | Acercar / alejar la cámara |

La zona para manejar es un cuadrado de unos 236 m de lado alrededor del punto de partida.

## Stack
- **Vite**: servidor de desarrollo y build.
- **Three.js**: render 3D (WebGL), con GLTFLoader y Draco para el modelo del rover.
- **playwright-core**: verificación automática con el Chrome ya instalado, sin descargar navegadores.

## Cómo se usa
```bash
npm install
npm run dev     # abre http://localhost:5173
npm run check   # Chrome invisible: recorre la bienvenida y todos los mapas del menú, maneja en el último;
                #   guarda capturas y lista errores, avisos y mensajes de la consola
CHECK_MAP=1 npm run check   # lo mismo, pero maneja en Marte
```

## Estructura
- `src/main.js`: arma el render, cambia de mapa y corre el bucle y el manejo.
- `src/worlds/mars.js`, `src/worlds/moon.js`: cada mapa es un "mundo" (escena, suelo, cielo, luz, rocas, huellas y toma de la bienvenida).
- Marte: `src/terrain.js`, `src/atmosphere.js`, `src/moons.js`, `src/dust.js`.
- Luna: `src/moon/terrain.js` (valle, macizos y cráteres) y `src/moon/sky.js` (estrellas, Sol y Tierra).
- Compartido: `src/ground.js` (malla de suelo), `src/sun.js` (Sol y sombras), `src/rocks.js`, `src/post.js`.
- `src/rover.js`, `src/tracks.js`, `src/chase.js`, `src/input.js`: el rover, sus huellas, la cámara y el teclado.
- `src/menu.js`, `src/maps.js`, `index.html`, `src/style.css`: la bienvenida, el menú, la lista de mapas y las indicaciones en pantalla.
- `public/models/perseverance.glb`: el modelo de la NASA. `public/draco/`: el decodificador Draco de three.js.
- `scripts/check.mjs`: la verificación (`npm run check`).

## Cuándo está terminado
Cada pedido se da por terminado cuando `npm run check` no reporta errores y las capturas muestran todo lo pedido.

El plan de ejecución está en [plan.md](plan.md).
