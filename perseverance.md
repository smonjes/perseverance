# Perseverance

Escena 3D en tiempo real de Marte con aspecto cinematográfico, hecha con **Vite** y **Three.js**, que se ve en el navegador. Sobre el paisaje se maneja el rover **Perseverance**, con el modelo 3D oficial de la NASA en tamaño real.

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

## Controles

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
npm run check   # Chrome invisible: capturas al inicio y después de manejar, errores y mensajes de la consola
```

## Estructura
- `src/main.js`: arma la escena, el bucle y el manejo.
- `src/terrain.js`, `src/rocks.js`, `src/atmosphere.js`, `src/moons.js`, `src/dust.js`, `src/post.js`: el paisaje.
- `src/rover.js`, `src/tracks.js`, `src/chase.js`, `src/input.js`: el rover, sus huellas, la cámara y el teclado.
- `public/models/perseverance.glb`: el modelo de la NASA. `public/draco/`: el decodificador Draco de three.js.
- `scripts/check.mjs`: la verificación (`npm run check`).

## Cuándo está terminado
Cada pedido se da por terminado cuando `npm run check` no reporta errores y las capturas muestran todo lo pedido.

El plan de ejecución está en [plan.md](plan.md).
