# Base de datos

PostgreSQL 16 accedido mediante **Prisma 7** (generador `prisma-client` en `api/src/generated/prisma`, `moduleFormat = "cjs"`, adapter `@prisma/adapter-pg`; la URL vive en `api/prisma.config.ts`). Fuente de verdad: [`api/prisma/schema.prisma`](../api/prisma/schema.prisma).

## Diagrama ER

```mermaid
erDiagram
  User ||--o{ Order : "places"
  User ||--o{ PasswordResetToken : "has"
  User ||--o{ WishlistItem : "saves"
  User ||--o{ Review : "writes"

  Customer ||--o{ Order : "has"
  Discount ||--o{ Order : "applies_to"
  ShippingMethod ||--o{ Order : "ships"

  Order ||--o{ OrderItem : "contains"
  Order ||--o{ PaymentEvent : "logs"

  Category ||--o{ Product : "groups"
  Product ||--o{ ProductVariant : "has"
  Product ||--o{ OrderItem : "ordered_in"
  Product ||--o{ WishlistItem : "wishlisted_in"
  Product ||--o{ Review : "reviewed_in"
  ProductVariant ||--o{ OrderItem : "ordered_as"

  User {
    uuid id PK
    string email UK
    string passwordHash "nullable (OAuth)"
    string googleId UK
    string githubId UK
    string name
    string avatarUrl
    Role role
    int tokenVersion
  }

  PasswordResetToken {
    uuid id PK
    uuid userId FK
    string token UK "SHA-256"
    datetime expiresAt
  }

  Category {
    uuid id PK
    string slug UK
    string name
    string image
    boolean isVisible
  }

  Product {
    uuid id PK
    string name
    decimal price
    int stock
    float ratingAvg
    int ratingCount
    uuid categoryId FK
  }

  ProductVariant {
    uuid id PK
    uuid productId FK
    string size
    string color
    string sku UK
    int stock
    decimal price "override"
  }

  Customer {
    uuid id PK
    string email UK
    string name
  }

  Order {
    uuid id PK
    int number UK "autoincrement"
    uuid customerId FK
    uuid userId FK
    OrderStatus status
    string currency
    decimal subtotal
    decimal discountTotal
    decimal shippingTotal
    decimal total
    PaymentProviderId provider
    string providerRef
    string paymentRef
    boolean stockReserved
    datetime expiresAt
    uuid discountId FK
    uuid shippingMethodId FK
  }

  OrderItem {
    uuid id PK
    uuid orderId FK
    uuid productId FK
    uuid variantId FK
    string sizeLabel
    string colorLabel
    int quantity
    decimal unitPrice
  }

  PaymentEvent {
    uuid id PK
    PaymentProviderId provider
    string eventId
    string type
    uuid orderId FK
  }

  ShippingMethod {
    uuid id PK
    string name
    decimal price
    decimal freeOver
    int minDays
    int maxDays
    boolean isActive
  }

  Discount {
    uuid id PK
    string code UK
    DiscountType type
    decimal value
    decimal minSubtotal
    int usesCount
    int limit
    DiscountStatus status
  }

  WishlistItem {
    uuid userId PK,FK
    uuid productId PK,FK
  }

  Review {
    uuid id PK
    uuid productId FK
    uuid userId FK
    int rating
    boolean verified
    ReviewStatus status
  }

  NewsletterSubscriber {
    uuid id PK
    string email UK
  }
```

## Tablas

### `users` (model `User`)

Cuentas con acceso a la plataforma (compradores y administradores).

| Columna | Tipo | Notas |
|---|---|---|
| `id` | `uuid` PK | |
| `email` | `text` unique | normalizado en minúsculas al grabar |
| `passwordHash` | `text?` | `bcryptjs` (10 rounds); `null` para cuentas creadas por OAuth |
| `googleId` | `text?` unique | identificador de Google OAuth |
| `githubId` | `text?` unique | identificador de GitHub OAuth |
| `name` | `text?` | nombre visible |
| `avatarUrl` | `text?` | URL del avatar |
| `role` | enum `Role` | `USER` \| `ADMIN`, default `USER` |
| `tokenVersion` | `int` | default `0`; se incrementa al cambiar o restablecer la contraseña para invalidar JWT previos |
| `createdAt` / `updatedAt` | `timestamp` | |

Relaciones: `orders` (1‑n), `passwordResetTokens` (1‑n), `wishlist` (1‑n), `reviews` (1‑n).

### `password_reset_tokens` (model `PasswordResetToken`)

Tokens de recuperación de contraseña, single-use, con 1 hora de vida.

| Columna | Tipo | Notas |
|---|---|---|
| `id` | `uuid` PK | |
| `userId` | `uuid` FK → `users.id` | `onDelete: Cascade` |
| `token` | `text` unique | hash **SHA-256** del token enviado por email (nunca en claro) |
| `expiresAt` | `timestamp` | |
| `createdAt` | `timestamp` | |

Índice: `(userId)`.

### `Product`

Producto del catálogo.

| Columna | Tipo | Notas |
|---|---|---|
| `id` | `uuid` PK | |
| `name` | `text` | |
| `description` | `text?` | |
| `price` | `decimal(10,2)` | precio base |
| `stock` | `int` | default `0`; sin variantes es el stock propio, con variantes refleja la suma de sus variantes |
| `imageUrl` | `text?` | imagen principal |
| `images` | `text[]` | galería adicional (default `[]`) |
| `isNew` / `isSale` / `isFeatured` | `boolean` | flags de catálogo (default `false`) |
| `ratingAvg` | `float` | default `0`; promedio agregado de reseñas `PUBLISHED` |
| `ratingCount` | `int` | default `0`; total de reseñas `PUBLISHED` |
| `categoryId` | `uuid?` FK → `Category.id` | `onDelete: SetNull` |
| `createdAt` / `updatedAt` | `timestamp` | |

Índices: `(categoryId)`, `(createdAt)`. Relaciones: `variants`, `orderItems`, `wishlistedBy`, `reviews`, `category`.

### `ProductVariant`

Combinación talla + color de un producto. Si un producto define variantes, el checkout exige `variantId` y descuenta stock de la variante.

| Columna | Tipo | Notas |
|---|---|---|
| `id` | `uuid` PK | |
| `productId` | `uuid` FK → `Product.id` | `onDelete: Cascade` |
| `size` | `text?` | |
| `color` | `text?` | hex o nombre |
| `sku` | `text?` unique | |
| `stock` | `int` | default `0` |
| `price` | `decimal(10,2)?` | override opcional del precio base |
| `createdAt` / `updatedAt` | `timestamp` | |

Constraints: `@@unique([productId, size, color])` · Índice: `(productId)`.

### `Category`

Categorías del catálogo.

| Columna | Tipo | Notas |
|---|---|---|
| `id` | `uuid` PK | |
| `slug` | `text` unique | URL-friendly |
| `name` | `text` | |
| `image` | `text?` | imagen de categoría |
| `isVisible` | `boolean` | default `true` |
| `createdAt` / `updatedAt` | `timestamp` | |

### `Customer`

Registro de cliente (separado de `User` para soportar pedidos manuales o de invitados). El checkout hace upsert por email con el del usuario autenticado.

| Columna | Tipo | Notas |
|---|---|---|
| `id` | `uuid` PK | |
| `email` | `text` unique | |
| `name` | `text` | |
| `createdAt` / `updatedAt` | `timestamp` | |

### `Order`

Pedido realizado. Incluye desglose calculado en el servidor, datos de pasarela, reserva de inventario, dirección, método de envío y cupón.

| Columna | Tipo | Notas |
|---|---|---|
| `id` | `uuid` PK | |
| `number` | `int` unique autoincrement | número legible (`#1001`…) para el cliente y el panel |
| `customerId` | `uuid` FK → `Customer.id` | obligatorio |
| `userId` | `uuid?` FK → `users.id` | `onDelete: SetNull` |
| `status` | enum `OrderStatus` | default `PENDING` |
| `currency` | `text` | default `"USD"` (ISO 4217) |
| `subtotal` / `discountTotal` / `shippingTotal` / `total` | `decimal(10,2)` | calculados server-side en centavos |
| `paymentMethod` | `text` | etiqueta visible (ej. `"Tarjeta (Stripe)"`, `"PayPal"`, `"Mercado Pago"`, `"Pago simulado (demo)"`) |
| `provider` | enum `PaymentProviderId?` | `STRIPE` \| `PAYPAL` \| `MERCADOPAGO` \| `SIMULATED` |
| `providerRef` | `text?` | ID de sesión / orden / preferencia en la pasarela |
| `paymentRef` | `text?` | ID del cobro en la pasarela (usado para reembolsos) |
| `paidAt` | `timestamp?` | fecha de cobro confirmado |
| `expiresAt` | `timestamp?` | vencimiento de reserva en órdenes `PENDING` |
| `stockReserved` | `boolean` | default `false`; evita liberar stock/cupón dos veces |
| `discountId` | `uuid?` FK → `Discount.id` | `onDelete: SetNull` |
| `couponCode` | `text?` | snapshot del código aplicado |
| `shippingMethodId` | `uuid?` FK → `shipping_methods.id` | `onDelete: SetNull` |
| `shippingName`, `shippingPhone`, `shippingLine1`, `shippingLine2`, `shippingCity`, `shippingRegion`, `shippingPostal`, `shippingCountry` | `text?` | dirección de entrega |
| `trackingNumber` | `text?` | número de seguimiento al marcar `SHIPPED` |
| `createdAt` / `updatedAt` | `timestamp` | |

Constraints e índices: `@@unique([provider, providerRef])`, `(userId, createdAt)`, `(status, createdAt)`, `(status, expiresAt)`, `(customerId)`.

### `OrderItem`

Línea de pedido. Guarda snapshot de `unitPrice`, `sizeLabel` y `colorLabel` para preservar histórico.

| Columna | Tipo | Notas |
|---|---|---|
| `id` | `uuid` PK | |
| `orderId` | `uuid` FK → `Order.id` | `onDelete: Cascade` |
| `productId` | `uuid` FK → `Product.id` | |
| `variantId` | `uuid?` FK → `ProductVariant.id` | `onDelete: SetNull` |
| `sizeLabel` / `colorLabel` | `text?` | snapshot |
| `quantity` | `int` | |
| `unitPrice` | `decimal(10,2)` | snapshot |

Índices: `(orderId)`, `(productId)`, `(variantId)`.

### `payment_events` (model `PaymentEvent`)

Registro de eventos de pago procesados para garantizar idempotencia en webhooks y confirmaciones.

| Columna | Tipo | Notas |
|---|---|---|
| `id` | `uuid` PK | |
| `provider` | enum `PaymentProviderId` | |
| `eventId` | `text` | identificador único del evento en la pasarela |
| `type` | `text` | tipo de evento |
| `orderId` | `uuid?` FK → `Order.id` | `onDelete: SetNull` |
| `createdAt` | `timestamp` | |

Constraints e índices: `@@unique([provider, eventId])`, `(orderId)`.

### `shipping_methods` (model `ShippingMethod`)

Tarifas y plazos de envío disponibles en el checkout.

| Columna | Tipo | Notas |
|---|---|---|
| `id` | `uuid` PK | |
| `name` | `text` | |
| `description` | `text?` | |
| `price` | `decimal(10,2)` | |
| `freeOver` | `decimal(10,2)?` | subtotal mínimo para envío gratis (`null` = nunca) |
| `minDays` / `maxDays` | `int` | defaults `2` / `5` |
| `isActive` | `boolean` | default `true` |
| `sortOrder` | `int` | default `0` |
| `createdAt` / `updatedAt` | `timestamp` | |

### `Discount`

Códigos promocionales aplicados en el checkout (`/api/checkout/quote` y `POST /api/checkout`).

| Columna | Tipo | Notas |
|---|---|---|
| `id` | `uuid` PK | |
| `code` | `text` unique | guardado en mayúsculas |
| `description` | `text?` | |
| `type` | enum `DiscountType` | `PERCENT` \| `FIXED` \| `SHIPPING` |
| `value` | `decimal(10,2)` | porcentaje (≤ 100) o monto fijo |
| `minSubtotal` | `decimal(10,2)?` | subtotal mínimo requerido |
| `usesCount` | `int` | default `0`; incluye usos confirmados + reservados por órdenes `PENDING` |
| `limit` | `int?` | máximo de usos totales |
| `status` | enum `DiscountStatus` | `ACTIVE` \| `SCHEDULED` \| `EXPIRED` |
| `startsAt` / `expiresAt` | `timestamp?` | ventana de vigencia |
| `createdAt` / `updatedAt` | `timestamp` | |

### `wishlist_items` (model `WishlistItem`)

Favoritos de cada usuario.

| Columna | Tipo | Notas |
|---|---|---|
| `userId` | `uuid` PK, FK → `users.id` | `onDelete: Cascade` |
| `productId` | `uuid` PK, FK → `Product.id` | `onDelete: Cascade` |
| `createdAt` | `timestamp` | |

PK compuesta: `@@id([userId, productId])` · Índice: `(productId)`.

### `reviews` (model `Review`)

Reseñas de clientes sobre productos (máximo una por usuario y producto).

| Columna | Tipo | Notas |
|---|---|---|
| `id` | `uuid` PK | |
| `productId` | `uuid` FK → `Product.id` | `onDelete: Cascade` |
| `userId` | `uuid` FK → `users.id` | `onDelete: Cascade` |
| `rating` | `int` | 1 a 5 |
| `title` | `text?` | |
| `body` | `text` | mínimo 10 caracteres |
| `verified` | `boolean` | default `false`; `true` si el autor tiene una orden pagada con ese producto |
| `status` | enum `ReviewStatus` | `PUBLISHED` (default) \| `HIDDEN` |
| `createdAt` / `updatedAt` | `timestamp` | |

Constraints e índices: `@@unique([productId, userId])`, `(productId, status, createdAt)`.

### `newsletter_subscribers` (model `NewsletterSubscriber`)

Correos suscritos al boletín del storefront.

| Columna | Tipo | Notas |
|---|---|---|
| `id` | `uuid` PK | |
| `email` | `text` unique | |
| `createdAt` / `updatedAt` | `timestamp` | |

## Enums

- **`Role`** · `USER`, `ADMIN`
- **`OrderStatus`** · `PENDING`, `PROCESSING`, `SHIPPED`, `DELIVERED`, `CANCELLED`, `REFUNDED`
  - Transiciones manuales desde el panel: `PENDING → CANCELLED`, `PROCESSING → SHIPPED`, `SHIPPED → DELIVERED`.
  - El paso a `PROCESSING` ocurre solo vía pasarela (webhook/confirmación); `REFUNDED` solo vía `POST /api/orders/:id/refund`.
- **`PaymentProviderId`** · `STRIPE`, `PAYPAL`, `MERCADOPAGO`, `SIMULATED`
- **`ReviewStatus`** · `PUBLISHED`, `HIDDEN`
- **`DiscountType`** · `PERCENT`, `FIXED`, `SHIPPING`
- **`DiscountStatus`** · `ACTIVE`, `SCHEDULED`, `EXPIRED`

## Reglas de integridad notables

- Borrar una **`Category`** deja sus productos con `categoryId = null`.
- Borrar un **`User`** deja sus órdenes con `userId = null` (preserva histórico) y borra en cascada sus `PasswordResetToken`, `WishlistItem` y `Review`.
- Borrar un **`Product`** borra en cascada sus `ProductVariant`, `WishlistItem` y `Review`.
- Borrar una **`ProductVariant`** deja `OrderItem.variantId = null`, conservando `sizeLabel` y `colorLabel`.
- Borrar una **`Order`** borra en cascada sus `OrderItem` y deja `PaymentEvent.orderId = null`.
- Borrar un **`ShippingMethod`** o **`Discount`** referenciado en órdenes deja la FK en `null` (además, `DELETE /api/shipping-methods/:id` desactiva con `isActive = false` si tiene pedidos asociados).

## Migraciones

Historial versionado en `api/prisma/migrations/` (12 migraciones hasta `20261017230000_checkout_multiprovider_reviews_wishlist`).

- En contenedores, `api/docker-entrypoint.sh` ejecuta `prisma migrate deploy` automáticamente al arrancar.
- En desarrollo local:
  ```bash
  pnpm db:deploy                                                        # aplica migraciones pendientes
  pnpm --filter ecommerce-api exec prisma migrate dev --name <cambio>   # crea y aplica una nueva migración
  pnpm --filter ecommerce-api db:generate                               # regenera el cliente Prisma 7
  ```

## Seed

[`api/prisma/seed.ts`](../api/prisma/seed.ts) es idempotente (conserva los usuarios y limpia y recrea el resto respetando FKs):

- **6 usuarios**: `admin@admin.com` (`ADMIN`, clave `admin123`), `user@user.com` (`USER`, clave `user123`) y 4 usuarios demo adicionales para reseñas.
- **4 categorías**: Mujer, Hombre, Accesorios, Calzado.
- **7 productos** con sus **variantes talla/color** y stock determinista (incluye combinaciones agotadas para pruebas).
- **3 métodos de envío**: Envío estándar ($6.99, gratis desde $80), Envío express ($14.90) y Recojo en tienda ($0).
- **6 cupones**: `BIENVENIDA10`, `VERANO25`, `ENVIOGRATIS`, `AHORRA20`, `CYBERWOW` (`SCHEDULED`) y `PASCUA20` (`EXPIRED`).
- **7 clientes**, **13 órdenes** repartidas en los últimos 30 días (distintos estados y pasarelas), **9 reseñas** (con compras verificadas), **3 favoritos** y **1 suscriptor** al newsletter.

Ejecutar desde la raíz:

```bash
pnpm db:seed
```
