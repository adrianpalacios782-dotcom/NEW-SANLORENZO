# Visor de Bolsillo · Casa del Moto Méndez (San Lorenzo, Tarija)

Recorrido patrimonial interactivo 360° HD bajo la arquitectura **Sistema Antigravedad (Zero-Weight Architecture)**: **0% GPU en reposo**, proyección cilíndrica exacta, **Cinemática Histórica 1817–1820**, **Modo Presentación Interactivo**, **Guía IA Mariana** con voz real bilingüe (`ES | EN`) y streaming SSE, **Pasaporte Cultural** con plano SVG, desafío educativo 1820 y postal PNG descargable, **QR Wi-Fi automático** y **Panel de Analítica Municipal en vivo**.

## Estructura del Monorepo (`pnpm workspaces`)

- `packages/shared` — Fuente Única de Verdad validada con Zod (6 ambientes HD, 4 escenas cinemáticas 1817–1820, preguntas del Desafío 1820, catálogo multi-sitio de Tarija y `GuideStateMachine`).
- `apps/server` — API Express 5 + SSE streaming (`/api/guide/stream`), caché LRU de chips, almacenamiento de sesiones desacoplado, analítica municipal (`/api/analytics/*`), detección de red local (`/api/network-info`) y suite de **AI Evals** antialucinaciones.
- `apps/web` — Visor 3D móvil en Three.js on-demand (`RenderLoop` 0 FPS en reposo, `TextureCache` con `createImageBitmap`, shader GLSL Hoy ↔ 1820), `Cinematic1817Player`, `PresentationHud`, `PassportModal`, `DemoShowcaseModal`, `GyroController` y soporte **PWA offline**.
- `scripts/check-assets.mjs` — Guardia automática de presupuesto de activos WebP y convención ASCII kebab-case.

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

- Frontend: `http://localhost:5173/`
- Backend API: `http://localhost:8787/health`

### Variables de entorno opcionales (`apps/server/.env`)
Copia `apps/server/.env.example` a `apps/server/.env`. Si defines `GROQ_API_KEY`, Mariana responderá con Groq en streaming SSE; sin esa clave funciona offline con `GroundedLocalProvider` respaldado 100% por `@visor/shared`.

## Verificación y CI

```powershell
node scripts/check-assets.mjs
corepack pnpm -r build
corepack pnpm -r typecheck
corepack pnpm -r test
```
