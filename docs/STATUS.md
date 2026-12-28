# Estado

Al 27/12/2026. Entrega actual: **E1 terminada en local**. No hay ambiente publicado, ni datos reales, ni servicios contratados.

| Área | Estado | Detalle |
|---|---|---|
| Ingreso, cierre y recuperación de contraseña | Funcional | El correo sólo sale al buzón local (Mailpit) |
| Clubes: alta, suspensión, reactivación | Funcional | Panel del operador, sin acceso a personas |
| Invitaciones con vencimiento y anulación | Funcional | El enlace se copia y se envía a mano; no hay envío por correo |
| Roles, permisos editables, alcance por disciplina | Funcional | El alcance se guarda y restringe; todavía ningún módulo da permisos *dentro* de una disciplina (E2) |
| Datos, colores, escudo, sedes, disciplinas | Funcional | Escudo generado; subir un logo queda para E2 |
| Personas: alta, edición, baja, búsqueda, CSV | Funcional | Sin membresía, foto, legajo ni importador (E2) |
| Tutores: vincular, verificar, revocar | Funcional | Sin grupo familiar económico (E2) |
| Portal de familias | Parcial | Ve fichas; sin cuotas, carnet ni trámites |
| Auditoría | Funcional | Registro de sólo agregado, con pantalla |
| Cuotas, pagos, portería, caja, presupuesto, agenda | Pendiente | Ver [ROADMAP](ROADMAP.md) |

## Pruebas ejecutadas
| Suite | Resultado |
|---|---|
| Unitarias | 18 de 18 |
| Integración contra Postgres 17 local | 48 de 48 |
| Navegador (Chrome, 1280 px y 360 px) | 15 de 15 |
| Lint, tipos y build | Sin errores |

- **T01** (aislamiento entre clubes): cubierto en servicio, SQL directo, páginas y exportación. Falta archivos, que no existen hasta E2.
- **T02** (tutor y otro menor o relación revocada): cubierto en base y navegador.
- **T21** (360 px, teclado, errores): parcial. Revisado con axe sin fallas y sin desborde en las pantallas listadas en `responsive.spec.ts`. Falta prueba manual con lector de pantalla y corte de red.
- Control de las pruebas: al quitar a propósito el filtro de club, RLS de una tabla o el resguardo del último administrador, las suites fallan.

## No probado
Rendimiento con volumen, restauración de backup, despliegue, Safari y Firefox, y Supabase alojado (sólo el local).
