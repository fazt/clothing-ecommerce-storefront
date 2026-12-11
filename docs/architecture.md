# Arquitectura

Documento vivo del diseño técnico del proyecto (v3). Para la vista de producto y puesta en marcha, ver el [README](../README.md); para el diagrama completo, [`architecture-diagram.md`](./architecture-diagram.md); para el esquema de tablas, [`database.md`](./database.md).

## Mapa de servicios

El despliegue de referencia usa **Docker Compose** (`docker-compose.prod.yml`) detrás de **nginx** (`deploy/nginx.conf`) en un solo origen:

```
                              Browser / CLI / MCP
                                       │
                                       ▼
                        ┌─────────────────────────────┐
                        │  nginx (proxy :8126 → :80)  │
                        │  cabeceras de seguridad     │
                        └──────┬───────────────┬──────┘
                /api/*         │               │ /
                /uploads/*     ▼               ▼
                      ┌────────────────┐  ┌────────────────────┐
                      │ api (Express 5)│◀─│ web (Next.js 16)   │
                      │ port 4057      │  │ standalone · :5226 │
                      └───────┬────────┘  └────────────────────┘
                              │               (RSC → http://api:4057/api)
                              ├──▶ PostgreSQL 16 (db:5432)
                              ├──▶ Stripe · PayPal · Mercado Pago (REST)
                              ├──▶ Google · GitHub (OAuth 2.0 + PKCE)
                              ├──▶ Resend (emails transaccionales)
                              └──▶ Disco local (/uploads) o DO Spaces (S3)
```

Como alternativa, el repo incluye [`api/railway.json`](../api/railway.json) y [`web/railway.json`](../web/railway.json) para desplegar cada servicio en Railway usando `api/Dockerfile` y `web/Dockerfile` desde la raíz del monorepo.

## Flujo de datos web ↔ API

La web interactúa con la API por tres caminos:

| Quién llama | Módulo | URL base | Auth |
|---|---|---|---|
| Browser (Client Components) — mutaciones, tablas del dashboard, checkout, wishlist y reseñas | `web/src/lib/api-client.ts` | `NEXT_PUBLIC_API_URL` | cookie `auth-token` (`credentials: "include"`) |
| Server Components (RSC) — lecturas de catálogo, detalle y vistas server del panel | `web/src/lib/api.ts` | `API_URL` | cookie reenviada como `Authorization: Bearer` |
| Server Action puntual — suscripción al newsletter | `web/src/components/newsletter-actions.ts` | `API_URL` | pública (`POST /api/newsletter`) |

Los tipos compartidos viven en `web/src/lib/api-types.ts` (importable desde cliente y servidor). Toda escritura en PostgreSQL pasa siempre por la API; ni la web, ni la CLI (`cli/`), ni el servidor MCP (`mcp/`) acceden a la base directamente.

## Flujo de autenticación y OAuth

```
Browser                                   API (Express)              Web (Next server)
   │  POST /api/auth/login (credentials)       │                           │
   │ ─────────────────────────────────────────▶│ verify bcryptjs, sign JWT │
   │  Set-Cookie: auth-token (HttpOnly, Lax)   │                           │
   │ ◀─────────────────────────────────────────│                           │
   │                                                                       │
   │  GET /dashboard  (cookie auth-token)                                  │
   │ ─────────────────────────────────────────────────────────────────────▶│
   │                                           │  GET /api/me              │
   │                                           │  Authorization: Bearer …  │
   │                                           │ ◀─────────────────────────│
   │  HTML renderizado                                                     │
   │ ◀─────────────────────────────────────────────────────────────────────│
```

- **Emisión de sesión**: la cookie HttpOnly `auth-token` (`SameSite=Lax`, `Secure` en producción o según `COOKIE_SECURE`) la emite y la borra **solo la API** (`/api/auth/login`, `/api/auth/register`, `/api/auth/logout` y los callbacks OAuth).
- **Mismo origen vs. subdominios**: con nginx en un solo origen (`docker-compose.prod.yml`) no hace falta `COOKIE_DOMAIN`. En despliegues con subdominios separados (p. ej. Railway con `tu-dominio.com` y `api.tu-dominio.com`), configura `COOKIE_DOMAIN=tu-dominio.com` y `CORS_ORIGINS`.
- **Invalidación de sesiones (`tokenVersion`)**: `requireAuth` extrae el JWT de `Authorization: Bearer` o de la cookie `auth-token`, verifica la firma y consulta `users` en DB para validar `role` y `tokenVersion`. Cambiar o restablecer la contraseña incrementa `tokenVersion` e invalida automáticamente cualquier JWT previo.
- **Recuperación de contraseña**: los tokens en `password_reset_tokens` son single-use, caducan a la hora y se almacenan como hash **SHA-256** (nunca en claro). `POST /api/auth/forgot-password` nunca revela si el email existe.
- **OAuth (Google y GitHub)**: `GET /api/auth/providers` informa qué proveedores tienen credenciales configuradas. El flujo navega a `GET /api/auth/{google|github}` y retorna a `/callback` usando PKCE; si no hay credenciales, los botones no se muestran.
- **Guards en frontend**: `web/src/proxy.ts` protege `/dashboard/:path*` comprobando presencia de cookie; `(admin)/layout.tsx` invoca `requireAdminPage()` (`web/src/lib/session.ts`) y redirige a `/dashboard/my-orders` si el usuario no es `ADMIN`.

## Flujo de checkout multi-pasarela (`api/src/modules/payments`)

Todas las pasarelas implementan la interfaz común `PaymentProvider` (`api/src/modules/payments/providers/types.ts`):

- **Stripe Checkout** (`stripe.ts`) — REST directo sin SDK, verificación HMAC con tolerancia de timestamp.
- **PayPal Orders v2** (`paypal.ts`) — REST directo, verificación mediante `verify-webhook-signature` (`PAYPAL_WEBHOOK_ID`).
- **Mercado Pago Checkout Pro** (`mercadopago.ts`) — REST directo, verificación de `x-signature` (`MP_WEBHOOK_SECRET`).
- **Pago simulado** (`simulated.ts`) — pantalla interna `/checkout/simulated/[orderId]` para desarrollo/demos; **apagada por defecto en producción** salvo `PAYMENTS_SIMULATED_ENABLED=true`.

```
Browser                 Web                    API                       Pasarela          Postgres
  │  POST /checkout/quote (envío + cupón)      │                             │                 │
  │ ──────────────────────────────────────────▶│ calcula centavos (server)   │                 │
  │                                            │                             │                 │
  │  POST /checkout (auth + checkoutLimiter)   │                             │                 │
  │ ──────────────────────────────────────────▶│ reserva stock y cupón       │                 │
  │                                            │ (UPDATE condicional atómico)│────────────────▶│
  │                                            │ crea Order PENDING+expiresAt│────────────────▶│
  │                                            │ crea sesión/orden/pref      │                 │
  │                                            │ ───────────────────────────▶│                 │
  │                                            │  { providerRef, url }       │                 │
  │                                            │ ◀───────────────────────────│                 │
  │  201 { orderId, number, url }              │                             │                 │
  │ ◀──────────────────────────────────────────│                             │                 │
  │ ─────────── Redirige a pasarela ────────────────────────────────────────▶│                 │
  │                                            │                             │                 │
  │  Retorno /checkout/return                  │  Webhook firmado            │                 │
  │  POST /checkout/orders/:id/confirm         │  POST /webhooks/:provider   │                 │
  │ ──────────────────────────────────────────▶│ ◀─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ │                 │
  │                                            │ registra payment_events     │────────────────▶│
  │                                            │ valida monto/moneda → PAID  │────────────────▶│
  │                                            │ email confirmación (Resend) │                 │
```

Garantías clave del flujo:

- **Precios siempre en el servidor**: `pricing.ts` calcula subtotal, descuento, envío y total en centavos enteros; el navegador nunca envía precios.
- **Sin sobreventa ni cupones sobre-usados**: al crear la orden se descuentan variantes/stock y se incrementa `Discount.usesCount` con `UPDATE` condicional dentro de transacción.
- **Idempotencia de webhooks y confirmaciones**: los webhooks se montan en `POST /api/webhooks/:provider` con `express.raw({ type: "*/*", limit: "1mb" })` **antes** de `express.json()` para verificar la firma sobre los bytes exactos. Cada aviso se registra en `payment_events` (`@@unique([provider, eventId])`) y valida monto y moneda cobrados.
- **Vencimiento automático**: el job periódico (`api/src/jobs.ts`, cada `JOBS_INTERVAL_MS`, por defecto 60 s) busca órdenes `PENDING` vencidas (`expiresAt <= now`) con `stockReserved = true`, las marca `CANCELLED` y libera stock y cupón una sola vez. En despliegues con varias réplicas, activa `JOBS_ENABLED=true` solo en una.
- **Pago tardío y reembolsos**: si llega un cobro válido sobre una orden ya vencida, intenta re-reservar el stock y, si ya no alcanza, ejecuta reembolso automático. Desde el panel, `POST /api/orders/:id/refund` reembolsa por la pasarela original, devuelve el stock y pasa el pedido a `REFUNDED`.

Endpoints de checkout y webhooks:

- `GET /api/checkout/methods` (público) — lista pasarelas habilitadas
- `POST /api/checkout/quote` (público) — cotización con envío y cupón
- `POST /api/checkout` (auth + `checkoutLimiter`) — crea orden reservando stock y cupón
- `GET /api/checkout/orders/:id` (auth, solo dueño) — consulta estado y desglose
- `POST /api/checkout/orders/:id/confirm` (auth, solo dueño) — confirma a la vuelta de la pasarela
- `POST /api/checkout/orders/:id/cancel` (auth, solo dueño) — cancela una orden `PENDING` y libera reserva
- `POST /api/checkout/orders/:id/simulate` (auth, solo dueño) — aprueba o rechaza en pasarela simulada
- `POST /api/webhooks/:provider` (`stripe` | `paypal` | `mercadopago`) — webhooks firmados (raw body)

## Flujo de uploads

Las imágenes se suben **a través de la API** (`POST /api/uploads`, `multer` en memoria con límite de 5 MB → `413` si se excede):

- El formato real se valida por **magic bytes** (`sniffImageType` en `api/src/lib/uploads.ts`: `image/jpeg`, `image/png`, `image/webp`, `image/avif`, `image/gif`), ignorando el `Content-Type` declarado por el cliente.
- `folder` admite `products`, `categories` o `avatars`; un usuario `USER` solo puede subir a `avatars` (el resto exige `ADMIN`).
- `STORAGE_DRIVER=local` (por defecto): guarda en `api/uploads/` y la API las sirve en `/uploads/*` (proxyeado por nginx en Docker).
- `STORAGE_DRIVER=spaces`: sube a DigitalOcean Spaces vía `@aws-sdk/client-s3` (`PutObjectCommand`, ACL `public-read`) y devuelve la URL pública o CDN (`DO_SPACES_CDN_ENDPOINT`).

## Seguridad y observabilidad

- **Cabeceras y CORS**: `helmet` (con `crossOriginResourcePolicy: "cross-origin"` para servir imágenes), `x-powered-by` deshabilitado, CORS explícito con `WEB_URL` + `CORS_ORIGINS` y `credentials: true`. En producción, nginx añade `X-Content-Type-Options`, `X-Frame-Options: DENY`, `Referrer-Policy`, `Permissions-Policy` y `COOP`.
- **Rate limiting** (`api/src/lib/rate-limit.ts`, desactivado en `NODE_ENV=test`):
  - `apiLimiter`: 300 req / min por IP en todo `/api`.
  - `loginLimiter`: 10 intentos fallidos / 15 min en `/auth/login` y `/auth/reset-password`.
  - `sensitiveLimiter`: 8 req / hora (todas las peticiones) en `/auth/register`, `/auth/forgot-password`, `/newsletter` y escritura de reseñas.
  - `checkoutLimiter`: 20 req / 10 min en `POST /api/checkout`.
- **Logs estructurados**: `pino` + `pino-http` en JSON; serializa `req.url` sin query strings (`pathOnly`) para evitar filtrar tokens de reset, códigos OAuth o `session_id`, e ignora `/api/health`.
- **Entorno y salud**: `api/src/config/env.ts` valida todas las variables con Zod al arrancar (falla rápido si falta `DATABASE_URL` o si `JWT_SECRET` tiene menos de 32 caracteres; variables vacías caen a sus defaults). `GET /api/health` ejecuta `SELECT 1` contra PostgreSQL y devuelve `503` si la base no responde.

## Módulos del backend

Montados en `api/src/routes.ts` (bajo `/api`) y `api/src/app.ts` (`/api/webhooks`, `/api/health`, `/uploads`):

| Módulo | Rutas base | Acceso | Notas |
|---|---|---|---|
| `auth` | `/api/auth` (`register`, `login`, `logout`, `forgot-password`, `reset-password`, `providers`, `google/*`, `github/*`) | Público | Cookie HttpOnly JWT, OAuth Google/GitHub con PKCE, tokens SHA-256 |
| `me` | `/api/me` (`GET /`, `PATCH /`, `PUT /password`, `GET /orders`) | Auth | Perfil, cambio de contraseña (sube `tokenVersion`), pedidos del cliente |
| `wishlist` | `/api/me/wishlist` (`GET /`, `GET /ids`, `PUT /:productId`, `DELETE /:productId`) | Auth | Favoritos del usuario en sesión |
| `products` | `/api/products` (CRUD · filtros `categoryId`, `stock=in\|low\|out`) | GET público · escritura ADMIN | Variantes sincronizadas preservando IDs + galería + rating agregado |
| `reviews` | `/api/products/:id/reviews` (`GET /`, `GET/PUT/DELETE /mine`) · `/api/reviews` (`GET /`, `PATCH /:id`, `DELETE /:id`) | Lectura pública · `/mine` Auth · `/reviews` ADMIN | Distribución de estrellas, `verified` por compra pagada, moderación `PUBLISHED`/`HIDDEN` |
| `categories` | `/api/categories` (CRUD · filtro `isVisible`) | GET público · escritura ADMIN | Slug único e imagen opcional |
| `shipping` | `/api/shipping-methods` (`GET /`, `GET /all`, `POST /`, `PATCH /:id`, `DELETE /:id`) | `GET /` público · resto ADMIN | Tarifas, envío gratis desde `freeOver`; borrar uno con pedidos lo desactiva |
| `payments` | `/api/checkout/*` · `/api/webhooks/:provider` | `methods`/`quote` públicos · resto Auth · webhooks firmados | Interfaz `PaymentProvider`, cotización, reserva atómica, idempotencia |
| `orders` | `/api/orders` (CRUD + `POST /:id/refund` · filtro `status`) | ADMIN | Transiciones válidas (`PENDING→CANCELLED`, `PROCESSING→SHIPPED`, `SHIPPED→DELIVERED`), tracking y reembolso |
| `customers` | `/api/customers` (CRUD · filtro `segment`) | ADMIN | Segmento derivado (`new` / `returning` / `vip`) |
| `discounts` | `/api/discounts` (CRUD · filtros `type`, `status`) | ADMIN | Porcentaje (≤ 100), fijo o envío gratis; `minSubtotal`, `startsAt`, `expiresAt`, `limit` |
| `analytics` | `/api/analytics/summary` | ADMIN | Solo ventas cobradas: ingresos 30 d, ticket medio, tasa de pago, top productos |
| `users` | `/api/users` (CRUD · filtro `role`) | ADMIN | Auto-guard: un admin no puede eliminarse ni degradar su propio rol |
| `storage` | `/api/uploads` (`POST /`) | Auth (`avatars`) · ADMIN (`products`, `categories`) | `multer` 5 MB, validación por magic bytes, driver `local` o `spaces` |
| `newsletter` | `/api/newsletter` (`POST /`) | Público (`sensitiveLimiter`) | Alta idempotente en `newsletter_subscribers` |
| `email` | — (servicio interno) | Interno | Resend: bienvenida, reset, confirmación de compra, envío con tracking y reembolso; sin clave loguea asunto/destinatario |

## Convenciones de la API

- **REST**: recursos en plural, `PATCH` para actualizaciones parciales, `204` sin cuerpo en `DELETE` (salvo soft-deactivate de envío con pedidos).
- **Listados** (`GET /<recurso>`): aceptan `page`, `pageSize` (1–100, default 10), `search` y filtros específicos; responden:
  ```json
  { "data": [...], "meta": { "page": 1, "pageSize": 10, "total": 42, "totalPages": 5 } }
  ```
- **Validación**: middleware `validate({ params, query, body })` con Zod 4 (`api/src/lib/validate.ts`, compatible con Express 5 redefiniendo propiedades con `Object.defineProperty`). Los errores responden `400`:
  ```json
  { "error": "Datos inválidos", "code": "VALIDATION_ERROR", "details": [{ "path": "email", "message": "Email inválido" }] }
  ```
  El cliente web (`ApiError.fieldErrors`) pinta esos mensajes junto a cada campo.

## Guards y permisos

```
optionalAuth → si hay token válido adjunta req.user; si no, continúa
requireAuth  → token válido (Bearer o cookie) + tokenVersion vigente → req.user = { id, email, role }
requireAdmin → requireAuth + role === 'ADMIN'
```

## Frontend: estructura, dashboard y storefront

Route groups de Next.js 16 (`web/src/app/`) para aislar layouts y temas:

```
web/src/app/
├── (store)/                  # layout editorial, fuentes Archivo Black + Manrope, CartProvider
│   ├── page.tsx              # home
│   ├── products/             # catálogo con filtros y detalle [slug] (variantes, wishlist, reseñas)
│   └── checkout/             # dirección, envío, cupón, pasarela · return/ · cancel/ · simulated/[orderId]/
├── (auth)/                   # login (con Google/GitHub OAuth), register, forgot-password, reset-password
├── dashboard/
│   ├── (admin)/              # layout protegido con requireAdminPage():
│   │   │                     # resumen, analytics, products, categories, orders, customers,
│   │   │                     # discounts, shipping, reviews, users, settings (estado real de pasarelas)
│   ├── my-orders/            # pedidos y seguimiento del cliente
│   ├── wishlist/             # favoritos del cliente
│   ├── profile/              # datos personales, contraseña y avatar
│   ├── chat/                 # vista de chat del panel
│   └── layout.tsx            # shell compartido (sidebar + header + Command Palette Ctrl+K)
├── sitemap.ts · robots.ts    # SEO dinámico
└── not-found.tsx · error.tsx # páginas de error
```

Componentes destacados de portada (`web/src/components/`):
- **`hero.tsx` (`Hero`)**: Client Component tipo carrusel con 3 slides por defecto (`DEFAULT_SLIDES`) y prop opcional `slides?: HeroSlide[]` pensada para conectarse a un origen dinámico/CMS más adelante. Incluye autoplay cada 6 s con pausa automática en hover/foco y respeto a `prefers-reduced-motion`, botón de pausa/reanudación, indicadores pill, contador, navegación por teclado (`ArrowLeft`/`ArrowRight`) y swipe táctil.
- **`testimonials.tsx` (`Testimonials`)**: carrusel de reseñas destacadas con icono `MessageSquareQuote` (`lucide-react`) antes del título y nombres completos de clientes sin abreviaciones.

- **Tablas y formularios del panel**: `components/dashboard/data-table.tsx` pagina, busca y filtra contra la API; los formularios `<recurso>-form.tsx` validan con Zod (`web/src/lib/schemas/`) vía `useApiForm`.
- **Command palette**: `⌘K` / `Ctrl+K` (`components/dashboard/command-palette.tsx`) comparte la navegación con el sidebar (`nav-config.ts`).
- **Persistencia del carrito**: `CartProvider` (`web/src/components/cart-provider.tsx`) en `localStorage` bajo `atelier:cart:v2` (con migración desde `v1`), agrupando líneas por `(productId, variantId)`.
- **Temas y fuentes**: `(store)/editorial.css` (`.shop-theme`), `dashboard/analytics.css` (`.analytics`) y `(auth)/auth.css`; todas las fuentes se cargan vía `next/font/google` con variables CSS.

## Entornos, ramas y despliegue

- **Ramas**: `develop` corresponde a **staging** y `main` a **producción** (ver [`AGENTS.md`](../AGENTS.md)). Cada cambio se desarrolla y verifica en `develop` antes de hacer merge a `main`.
- **Monorepo**: workspace `pnpm` 9 (`pnpm-workspace.yaml` + `pnpm-lock.yaml`) con 4 paquetes: `api` (`ecommerce-api`), `web` (`ecommerce-web`), `cli` (`ecommerce-cli`) y `mcp` (`ecommerce-mcp`).

| Ambiente | Web | API | Postgres |
|---|---|---|---|
| Desarrollo local | `http://127.0.0.1:5226` | `http://127.0.0.1:4057` | `127.0.0.1:5486` (`docker-compose.yml`) |
| Docker Compose prod | `http://127.0.0.1:8126` (nginx) | `http://127.0.0.1:8126/api` (interno `api:4057`) | interno `db:5432` |
| Railway | `https://tu-dominio.com` | `https://api.tu-dominio.com` | servicio Postgres gestionado |

- `api/docker-entrypoint.sh` ejecuta `prisma migrate deploy` (idempotente) en cada arranque; si `SEED_ON_START=true`, también corre el seed (solo recomendable para demos).
- `web/Dockerfile` genera build `output: "standalone"` (`web/server.js`) con `NEXT_PUBLIC_API_URL`, `NEXT_PUBLIC_SITE_URL` e `IMAGE_HOSTS` inyectados como build args.
