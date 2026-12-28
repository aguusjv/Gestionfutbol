# Decisiones

Las marcadas con ⚑ cambian algo sugerido en el brief.

| # | Decisión | Por qué | Costo o alternativa |
|---|---|---|---|
| 1 | Proyecto nuevo con Next.js, Postgres y Supabase | Es lo recomendado y no había código previo | — |
| 2 ⚑ | La app habla con Postgres directo, no por la API de Supabase | Transacciones reales para el dinero, SQL verificable y menos dependencia del proveedor | Hay que declarar el contexto en cada transacción; `withContext` es el único camino |
| 3 ⚑ | Tablas en el esquema `app`, no expuesto | Una política mal escrita no queda accesible desde Internet | No se usa el cliente de Supabase para datos |
| 4 | Permiso comprobado en servicio y en RLS | Un olvido en una capa lo frena la otra | Alguna comprobación repetida |
| 5 ⚑ | `tenant_users` para pertenencia de cuentas; `memberships` queda para socios | El brief usa nombres casi iguales para dos cosas distintas | — |
| 6 ⚑ | La configuración vive en `tenants`, sin `tenant_settings` | Son pocos campos y siempre se leen juntos | Se separa si crece |
| 7 | Sólo se listan permisos que ya hacen algo | Un permiso sin efecto engaña a quien administra | Cada módulo suma los suyos por migración |
| 8 | Cuentas sólo por invitación | Lo pide el brief; evita registros anónimos | — |
| 9 | El enlace de invitación se muestra una vez y se envía a mano | No hay proveedor de correo autorizado | Ver riesgo 1 en SECURITY |
| 10 | Nadie cambia su propio acceso | Evita autoasignarse permisos | Un club con un solo administrador necesita otra cuenta para sumarse roles |
| 11 | La tutoría da acceso sólo si alguien del club la verificó | Protege a menores | Un paso más en secretaría |
| 12 | La tutoría no se corta sola a los 18 | Podría romper cobros en curso | La ficha avisa que hay que revisarla; decisión abierta |
| 13 | Escudo generado con colores y diseño | Identidad por club sin subir archivos ni usar marcas ajenas | Logo propio en E2 |
| 14 | 404 para lo ajeno en páginas; 403 en la API sólo dentro del propio club | No revela qué clubes o personas existen | — |
| 15 | Sin pantallas de carga (`loading.tsx`) | Next.js respondería 200 antes de poder dar un 404 | Los botones muestran su estado; se revisa con pantallas lentas |
| 16 | TypeScript 6 y ESLint 9 | `eslint-config-next` y sus complementos no admiten todavía TypeScript 7 | Actualizar cuando lo hagan |
