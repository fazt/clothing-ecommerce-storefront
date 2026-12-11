# Verificación y QA (v3 y rama `develop`)

Registro de comprobaciones técnicas de la v3 (checkout multi-pasarela, envíos, reseñas, wishlist, Docker y Railway) y lista de QA manual antes de promover cambios de `develop` (staging) a `main` (producción).

## Registro de verificaciones recientes (2026-12-10, rama `develop`)

- [x] **Workspace pnpm y lockfile**: `pnpm-lock.yaml` presente y validado con `--frozen-lockfile` en `ecommerce-web` y `ecommerce-api`.
- [x] **Web (`ecommerce-web`)**: `pnpm --filter ecommerce-web typecheck`, `lint` y `build` (Next.js 16.2.4 Turbopack) pasaron sin errores.
- [x] **UI en navegador (`http://127.0.0.1:5226`)**:
  - **Hero Carousel** (`web/src/components/hero.tsx`): verificados los 3 slides, transición anterior/siguiente, bucle infinito, indicadores pill, pausa/reanudación, 3 estadísticas alineadas en una sola fila y controles visibles sobre el pliegue (`1280×712`), con todas las imágenes cargando sin errores de consola.
  - **Testimonios** (`web/src/components/testimonials.tsx`): verificado el icono `MessageSquareQuote` antes de `"Our happy customers"` y los nombres completos sin abreviaciones (`Sarah Mitchell`, `Alex Kim`, `James Lawson`, `Marta Sánchez`).
- [x] **Migraciones vs. schema**: 12 migraciones aplicadas sobre `atelier_test`, `prisma migrate diff --from-migrations prisma/migrations --to-schema prisma/schema.prisma --script` vacío y migración `20261017230000_checkout_multiprovider_reviews_wishlist` probada sobre copia de datos existentes sin pérdida.
- [x] **Tests automatizados (`ecommerce-api`)**: **3 archivos, 22 / 22 tests en verde** (`pnpm --filter ecommerce-api test`):
  - `api/test/auth.test.ts` (6 tests): login, 401/403/404, token de reset hasheado (SHA-256) e invalidación de sesiones por `tokenVersion` al cambiar contraseña.
  - `api/test/checkout.test.ts` (9 tests): cotización server-side, variante obligatoria, concurrencia sin sobreventa (8 compras simultáneas de 3 uds → 3 órdenes), límite de cupón atómico, pago simulado aprobado/rechazado con devolución de reserva, aislamiento de órdenes ajenas (404), vencimiento idempotente, webhook de Stripe firmado e idempotente y reembolso desde el panel.
  - `api/test/pricing.test.ts` (7 tests): reglas de cupones y verificación de firmas de Stripe y Mercado Pago.
- [x] **Imágenes Docker y Railway**: `api/Dockerfile` y `web/Dockerfile` verificados (sin cache mounts incompatibles con Railway) + `api/railway.json` y `web/railway.json` añadidos.

### Pendientes de QA / entrega

- [ ] **Flujos end-to-end en navegador** con `api` + seed activos y prueba completa de Docker de producción (`docker-compose.prod.yml`).
- [ ] **Capturas v3** en `docs/screenshots/`: hero carrusel, checkout con dirección/envío/cupón/pasarela, pago simulado, confirmación, reseñas en producto, favoritos, panel de reseñas, métodos de envío y ajustes de pasarelas.
- [ ] **Prueba end-to-end con credenciales sandbox reales** (Stripe test, PayPal sandbox con `PAYPAL_WEBHOOK_ID`, Mercado Pago `TEST-...` con `CURRENCY` de la cuenta) en entorno de staging.

## Comandos de comprobación rápida

```bash
pnpm install
pnpm db:up
pnpm db:deploy
pnpm --filter ecommerce-api exec prisma migrate diff \
  --from-migrations prisma/migrations --to-schema prisma/schema.prisma --script
pnpm db:seed
pnpm --filter ecommerce-api test
pnpm typecheck && pnpm lint && pnpm build
```

## Checklist de flujos en el navegador (dev: `http://127.0.0.1:5226`)

1. Registro → email de bienvenida registrado en el log (sin Resend) → login.
2. Producto con tallas/colores: combinaciones agotadas bloqueadas; favorito (corazón) visible en `/dashboard/wishlist`.
3. Reseña con `user@user.com`: aparece como «compra verificada» y actualiza el promedio del producto.
4. Checkout: dirección, método de envío (gratis desde $80), cupón (`BIENVENIDA10` / `VERANO25` / `ENVIOGRATIS`), pasarela «Pago simulado» → aprobar → confirmación `#10xx` con desglose y email en el log.
5. Rechazar pago simulado → `/checkout/cancel` → stock y cupón devueltos.
6. Orden `PENDING` vencida tras `ORDER_RESERVATION_MINUTES` → el job (`api/src/jobs.ts`) la cancela y libera la reserva.
7. Panel admin: Resumen/Analíticas solo cuentan pedidos pagados; pasar pedido a `SHIPPED` solicita tracking y envía email; «Reembolsar» devuelve el cobro; cancelar un pedido pagado devuelve `409`.
8. Panel → Envíos (crear/editar/desactivar), Reseñas (ocultar recalcula promedio), Ajustes (estado real de cada pasarela).
9. Móvil (375 px) y tema oscuro en checkout, reseñas y páginas del panel.

### Prueba con webhooks reales (opcional)

- Stripe test: `stripe listen --forward-to 127.0.0.1:4057/api/webhooks/stripe`
- PayPal sandbox: configurar webhook apuntando a `{API_URL}/api/webhooks/paypal` y definir `PAYPAL_WEBHOOK_ID`.
- Mercado Pago: usar credenciales `TEST-...`, `MP_WEBHOOK_SECRET` y `CURRENCY` acorde a la cuenta.

## Comprobación Docker de producción

```bash
cp .env.prod.example .env.prod   # POSTGRES_PASSWORD, JWT_SECRET (32+), COOKIE_SECURE=false si es HTTP local
docker compose -f docker-compose.prod.yml --env-file .env.prod up -d --build
curl -s http://127.0.0.1:8126/healthz && curl -s http://127.0.0.1:8126/api/health
docker compose -f docker-compose.prod.yml exec proxy nginx -t
```

Verificar:
- La pasarela simulada aparece **apagada** salvo que `PAYMENTS_SIMULATED_ENABLED=true`.
- `api/docker-entrypoint.sh` aplica migraciones al iniciar y conserva fin de línea LF.
- Al terminar pruebas locales: `docker compose -f docker-compose.prod.yml down -v`.

## Decisiones y riesgos conocidos

- El detalle de producto resuelve el slug recorriendo el catálogo (`getProductBySlug`); para catálogos de miles de productos conviene añadir un campo `slug` único en `Product`.
- El formulario de cupones del panel aún no expone `minSubtotal` ni `startsAt` (la API y el seed ya los soportan).
- El Resumen del panel consulta el listado completo de órdenes (`ordersApi.listAll`) para sus gráficos; con alto volumen conviene mover esos agregados a `/api/analytics`.
- Sin `RESEND_API_KEY`, los logs de email registran solo destinatario y asunto (nunca el enlace de reset con token).
- Si los tests de concurrencia llegaran a sufrir timeouts bajo carga, subir el `max` del pool de `PrismaPg`.
