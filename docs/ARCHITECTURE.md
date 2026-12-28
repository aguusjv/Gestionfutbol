# Arquitectura

Monolito modular: Next.js 16 (App Router), React 19, TypeScript, PostgreSQL 17 y Supabase Auth.

```mermaid
flowchart LR
  N[Navegador] -->|cookie httpOnly| P[proxy.ts<br/>sesión + CSP]
  P --> A[Páginas y acciones]
  A --> S[Servicios de dominio]
  S -->|withContext: transacción + contexto| D[(Postgres<br/>esquema app + RLS)]
  A -->|verificar JWT, ingresar| G[Supabase Auth]
```

## Cómo se atiende un pedido
1. `proxy.ts` renueva la sesión y fija la CSP. No autoriza.
2. `requireClub(slug)` busca el slug entre los clubes de la cuenta. Ajeno, suspendido o inexistente dan el mismo 404.
3. La acción valida con Zod y llama al servicio.
4. El servicio abre una transacción con `withContext`, que declara usuario y club, comprueba el permiso, opera y audita. Todo se confirma junto o nada.
5. RLS vuelve a comprobar pertenencia y permiso en cada fila.

## Carpetas
| Ruta | Contenido |
|---|---|
| `src/app/app/[club]` | Administración |
| `src/app/portal/[club]` | Familias |
| `src/app/platform` | Operador del SaaS |
| `src/modules/*` | Esquemas, servicios y acciones por dominio |
| `src/lib` | Base, sesión, errores, formato |
| `supabase/migrations` | Esquema, RLS y funciones |

## Lo que viene
- **Dinero (E3 en adelante):** funciones de servicio en una sola transacción, con bloqueo de filas en orden fijo, claves de negocio únicas y clave de idempotencia por operación.
- **Archivos (E2):** Supabase Storage privado, prefijo por club, URL firmada corta emitida después de autorizar.
- **Tareas (E3):** tabla de salida (outbox) en Postgres con bloqueo `skip locked`, antes que sumar otro servicio.
- **Integraciones:** adaptadores por proveedor; los simulados sólo en modo demo y rotulados.

## Hosting (sin contratar)
La app necesita Node 22 y la base Postgres 17 con Auth compatible. Sirve un hosting de Next.js más Supabase alojado, o ambos autohospedados. Elegirlo implica costo: se decide antes de E9.
