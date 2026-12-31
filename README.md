# Visor de Bolsillo · Casa del Moto Méndez (San Lorenzo, Tarija)

Recorrido patrimonial interactivo 360° HD bajo la arquitectura **Sistema Antigravedad (Zero-Weight Architecture)**: **0% GPU en reposo**, proyección cilíndrica exacta, **Modo Portal AR con Cámara y Caminata por Sensores**, **Cinemática Histórica 1817–1820**, **Modo Presentación Interactivo**, **Guía IA Mariana** con voz real bilingüe (`ES | EN`) y streaming SSE, **Pasaporte Cultural** con plano SVG, desafío educativo 1820 y postal PNG descargable, **QR Wi-Fi/HTTPS automático** y **Panel de Analítica Municipal en vivo**.

## Capacidades principales

- **Motor 3D 100% On-Demand (`0 FPS` en reposo):** sin bucle `requestAnimationFrame` continuo; renderiza solo al arrastrar, en transiciones GLSL `< 300 ms`, al enfocar hotspots o con movimiento angular `> 0.15°`.
- **6 ambientes reales en WebP HD:** proyección cilíndrica adaptativa con `precision highp float`, `#include <colorspace_fragment>`, mipmaps, filtrado anisotrópico máximo y nitidez adaptativa CAS.
- **Modo Portal AR con Cámara (`📷 AR`):** WebXR `immersive-ar` 6DOF en dispositivos Android ARCore y **Modo Portal AR Universal** (cámara trasera `getUserMedia` + giroscopio 360° + detector de pasos por acelerómetro `StepWalkDetector` + mezcla `Cámara Real ↔ 360°`) compatible con iOS y Android sin instalar apps.
- **Cinemática Histórica `1817–1820` (`🎬 1817`):** reloj temporal `2026 ➔ 1817`, 4 escenas fotorrealistas con movimiento *Ken Burns*, paisaje sonoro procedural Web Audio API (`0 KB`) y narración `ES | EN`.
- **Modo Presentación Interactivo (`▶ Presentar`):** coreografía en 3 actos por sala (enfoque al hotspot estrella + tarjeta *PiP*, pulso automático `Hoy → 1820`, pausa de decisión), capítulos `01..06` clicables y soporte para teclado / pasador de diapositivas (`←`/`→`/`RePág`/`AvPág`, `Espacio`, `T`, `F`, `Esc`).
- **Guía IA Unificada Mariana:** retrato editorial con anillo de onda sonora reactivo, voz real `ES | EN`, micrófono opcional, streaming SSE con `AbortController` y máquina de estados exclusiva (`idle | narrating | chatting | listening`).
- **Pasaporte Cultural + Educación + Gestión:** plano arquitectónico interactivo SVG, Desafío Histórico 1820 con insignia **«Guardián de la Historia Chapaca»** estampada en la **Postal Digital PNG (`1080×1350`)**, **QR Wi-Fi/HTTPS automático**, **Analítica Municipal en vivo (`📊 Datos Alcaldía`)** y **PWA offline selectiva**.

## Estructura del Monorepo (`pnpm workspaces`)

- `packages/shared` — Fuente Única de Verdad validada con Zod (6 ambientes HD, `mapCoord`, 4 escenas cinemáticas `1817–1820`, Desafío 1820, catálogo multi-sitio de Tarija y `GuideStateMachine`).
- `apps/server` — API Express 5 + SSE streaming (`/api/guide/stream`), caché LRU de chips, almacenamiento de sesiones desacoplado, analítica municipal (`/api/analytics/*`), detección de red local (`/api/network-info`) y suite de **AI Evals** antialucinaciones.
- `apps/web` — Visor 3D móvil en Three.js on-demand (`RenderLoop`, `TextureCache`, `PanoramaShader`, `CameraArController`, `StepWalkDetector`, `GyroController`, `AmbientSoundEngine`, `AutoTourController`), componentes UI (`IntroCover`, `Cinematic1817Player`, `PresentationHud`, `BottomDrawer`, `TimeSlider`, `HotspotLayer`, `PassportModal`, `DemoShowcaseModal`) y **PWA** (`manifest.webmanifest`, `sw.js`).
- `scripts/check-assets.mjs` — Guardia automática de presupuesto de activos WebP (`39` archivos verificados) y convención ASCII kebab-case.
- `docs/github-actions-ci.yml` — Plantilla lista para activar CI en `.github/workflows/ci.yml`.

## Inicio rápido

```powershell
corepack pnpm install
corepack pnpm -r build
```

Levantar en desarrollo (dos terminales):

```powershell
corepack pnpm --filter @visor/server dev
corepack pnpm --filter @visor/web dev
```

- Frontend local: `http://localhost:5173/`
- Backend API: `http://localhost:8787/health`

> **Nota para probar `📷 AR` (cámara y sensores) en celular:** los navegadores móviles (Safari iOS y Chrome Android) exigen **HTTPS** para habilitar cámara, giroscopio, acelerómetro y WebXR. Despliega el proyecto en HTTPS o usa un túnel temporal (por ejemplo Cloudflare Tunnel) y opcionalmente configura `PUBLIC_APP_URL` en `apps/server/.env` para que el QR apunte directo a esa URL.

### Variables de entorno opcionales (`apps/server/.env`)
Copia `apps/server/.env.example` a `apps/server/.env`:
- `GROQ_API_KEY`: habilita respuestas conversacionales con Groq en streaming SSE; sin esta clave funciona 100% offline con `GroundedLocalProvider` respaldado por `@visor/shared`.
- `PUBLIC_APP_URL`: URL pública HTTPS que se codificará automáticamente en el código QR.

## Verificación y CI (`18 / 18` tests + AI Evals)

```powershell
node scripts/check-assets.mjs
corepack pnpm -r build
corepack pnpm -r typecheck
corepack pnpm -r test
```
