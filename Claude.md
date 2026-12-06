# Perseverance: simulación 3D

Proyecto para construir una simulación 3D del rover Perseverance de la NASA explorando la superficie de Marte. Se ejecuta en el navegador.

## Tecnología

- **Three.js** cargado desde un CDN, sin instalar nada ni usar herramientas de compilación.
- **HTML, CSS y JavaScript** puros.
- Para verla, se abre `index.html` en el navegador o con un servidor local simple.

## Pasos para construirla

1. **Preparar el proyecto:** crear `index.html` y `main.js`, y cargar Three.js y `OrbitControls` desde un CDN.
2. **Escena básica:** crear el renderizador, la cámara y las luces (un sol tenue y una luz ambiental rojiza), y añadir controles para mover la cámara con el ratón.
3. **Terreno marciano:** generar un suelo con relieve (colinas y cráteres) en tonos ocre y rojizos, rocas repartidas y un cielo color caramelo con niebla.
4. **Modelar el rover:** construirlo con figuras geométricas:
   - Chasis (cuerpo principal) y el generador RTG en la parte trasera.
   - Seis ruedas con suspensión *rocker-bogie*.
   - Mástil con la cabeza de cámaras (Mastcam-Z / SuperCam).
   - Brazo robótico con la herramienta en la punta, y la antena de comunicaciones.
5. **Movimiento:** conducir el rover con el teclado (W/A/S/D o flechas). Las ruedas giran, el rover sigue el relieve del terreno y la cámara lo acompaña.
6. **Animaciones y detalles:** mover el brazo robótico y el mástil, levantar polvo al avanzar y, de forma opcional, añadir el helicóptero Ingenuity.
7. **Panel de datos (HUD):** mostrar en pantalla la velocidad, la posición, la distancia recorrida y el día marciano (*sol*).
8. **Pulir y probar:** ajustar las sombras, los colores y el rendimiento, y comprobar que funciona bien en el navegador.

## Convenciones

- Los textos de la interfaz y los comentarios del código van en español.
- Avanzar paso a paso y probar la simulación en el navegador al terminar cada paso.
