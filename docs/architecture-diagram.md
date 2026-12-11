# Diagrama de arquitectura

Vista general del monorepo (v3): quién habla con quién y por qué camino. El detalle de cada flujo está en [`architecture.md`](./architecture.md) y el modelo de datos en [`database.md`](./database.md).

```mermaid
flowchart LR
  subgraph CLIENTS["Clientes"]
    direction TB
    BROWSER["Navegador<br/>clientes y admins"]
    CLI["CLI ecom<br/>cli · Commander"]
    MCP["Servidor MCP<br/>mcp · stdio"]
  end

  PROXY["nginx · deploy/nginx.conf<br/>un solo origen (:8126 → :80)<br/>/ → web · /api y /uploads → api"]

  subgraph WEB["web · Next.js 16 standalone (:5226)"]
    direction TB
    EDGE["proxy.ts<br/>protege /dashboard/** por cookie"]
    STORE["(store)<br/>home · catálogo · producto<br/>reseñas · carrito · checkout"]
    AUTHUI["(auth)<br/>login · registro · OAuth<br/>recuperar contraseña"]
    DASH["dashboard<br/>admin: CRUD, analytics, envíos,<br/>reseñas y ajustes<br/>cliente: pedidos, favoritos y perfil"]
    RSC["Server Components<br/>lib/api.ts · lecturas"]
    SA["Server Action<br/>newsletter-actions.ts"]
    CC["Client Components<br/>lib/api-client.ts<br/>mutaciones y tablas"]
  end

  subgraph API["api · Express 5 + TypeScript (:4057)"]
    direction TB
    MW["Middleware<br/>helmet · CORS · pino · rate-limit<br/>cookie-parser · Zod · requireAuth/Admin"]
    PUB["Públicos<br/>products · categories · shipping-methods<br/>reviews (lectura) · newsletter<br/>checkout/methods y quote"]
    ACC["Cuenta (Auth)<br/>auth (JWT + OAuth Google/GitHub)<br/>me · me/wishlist · reviews/mine"]
    ADM["Solo ADMIN<br/>users · customers · orders (+ refund)<br/>discounts · analytics · shipping CRUD<br/>reviews moderación · escritura catálogo"]
    PAY["payments<br/>PaymentProvider: Stripe · PayPal<br/>Mercado Pago · Simulado<br/>/checkout · /webhooks/:provider"]
    JOBS["jobs.ts<br/>vence órdenes PENDING<br/>y libera stock/cupón"]
    UPL["storage<br/>POST /uploads · multer<br/>validación magic bytes"]
    MAIL["email<br/>servicio interno"]
    PRISMA["Prisma 7 Client<br/>@prisma/adapter-pg"]
  end

  DB[("PostgreSQL 16<br/>User · PasswordResetToken<br/>Product · ProductVariant · Category<br/>Customer · Order · OrderItem<br/>PaymentEvent · ShippingMethod<br/>Discount · WishlistItem · Review<br/>NewsletterSubscriber")]

  subgraph EXT["Servicios externos y almacenamiento"]
    direction TB
    STRIPE["Stripe Checkout"]
    PAYPAL["PayPal Orders v2"]
    MP["Mercado Pago<br/>Checkout Pro"]
    OAUTH["Google · GitHub<br/>OAuth 2.0 + PKCE"]
    RESEND["Resend<br/>emails transaccionales"]
    SPACES["Disco local (/uploads)<br/>o DigitalOcean Spaces (S3)"]
  end

  BROWSER -->|"HTTP/HTTPS"| PROXY
  PROXY -->|"/"| EDGE
  PROXY -->|"/api/* y /uploads/*"| MW
  EDGE --> STORE & AUTHUI & DASH
  STORE & DASH --> RSC
  STORE --> SA
  STORE & AUTHUI & DASH --> CC

  CC -->|"fetch + cookie auth-token"| PROXY
  RSC -->|"API_URL interna + Bearer"| MW
  SA -->|"POST /api/newsletter"| MW
  CLI -->|"REST + Bearer"| MW
  MCP -->|"REST + Bearer"| MW

  MW --> PUB & ACC & ADM & PAY & UPL
  PUB & ACC & ADM & PAY & JOBS --> PRISMA
  PRISMA --> DB

  ACC -->|"bienvenida / reset"| MAIL
  ADM -->|"enviado / reembolso"| MAIL
  PAY -->|"confirmación / reembolso"| MAIL
  MAIL --> RESEND

  ACC <-->|"OAuth PKCE"| OAUTH
  PAY -->|"crea sesión / confirma / reembolsa"| STRIPE & PAYPAL & MP
  STRIPE & PAYPAL & MP -.->|"webhooks firmados (raw body)"| PAY
  UPL -->|"putLocal / PutObject"| SPACES
  BROWSER -.->|"redirige para pagar"| STRIPE & PAYPAL & MP
  BROWSER -.->|"redirige OAuth"| OAUTH

  classDef client fill:#eef2ff,stroke:#6366f1,color:#1e1b4b
  classDef proxy fill:#fef9c3,stroke:#ca8a04,color:#422006
  classDef web fill:#ecfeff,stroke:#0891b2,color:#083344
  classDef api fill:#f0fdf4,stroke:#16a34a,color:#052e16
  classDef data fill:#fff7ed,stroke:#ea580c,color:#431407
  classDef ext fill:#f5f5f4,stroke:#78716c,color:#1c1917

  class BROWSER,CLI,MCP client
  class PROXY proxy
  class EDGE,STORE,AUTHUI,DASH,RSC,SA,CC web
  class MW,PUB,ACC,ADM,PAY,JOBS,UPL,MAIL,PRISMA api
  class DB data
  class STRIPE,PAYPAL,MP,OAUTH,RESEND,SPACES ext
```

**Cómo leerlo**

- **Flecha continua**: llamada directa. **Flecha punteada**: redirección del navegador o webhook entrante de pasarela.
- **Proxy de un solo origen**: en Docker (`docker-compose.prod.yml`), nginx expone web y API en el mismo origen (`PUBLIC_URL`). En desarrollo local (`127.0.0.1:5226` y `127.0.0.1:4057`) o en Railway con subdominios separados, el navegador llama directamente a `NEXT_PUBLIC_API_URL` con CORS explícito.
- **Sesión**: JWT emitido por la API en la cookie HttpOnly `auth-token`. El navegador la envía automáticamente; los Server Components de Next, la CLI y el servidor MCP la envían como `Authorization: Bearer`.
- **Escrituras centralizadas**: toda operación sobre PostgreSQL pasa por la API; ni la web, ni la CLI ni el MCP tocan la base directamente.
