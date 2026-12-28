# Estado

Al 27/12/2026. Entrega actual: **E2 terminada en local**. No hay ambiente publicado, ni datos reales, ni servicios contratados.

| Área | Estado | Detalle |
|---|---|---|
| Ingreso, cierre y recuperación de contraseña | Funcional | El correo sólo sale al buzón local (Mailpit) |
| Clubes, invitaciones, roles y permisos | Funcional | El enlace de invitación se copia y se envía a mano |
| Datos, colores, escudo, sedes, disciplinas, temporadas | Funcional | Escudo generado; no se puede subir un logo propio |
| Personas y tutores | Funcional | Sin foto de la persona |
| Socios: alta, número, categoría, suspensión, baja, reingreso, historial | Funcional | Sin cuotas (E3) |
| Grupo familiar con responsable de pago | Funcional | El descuento por hermanos llega con las cuotas (E3) |
| Categorías deportivas, cupo, lista de espera, inscripciones | Funcional | La vacante liberada se asigna a mano, sin aviso automático |
| Importador CSV y XLSX | Funcional | Sólo crea personas y socios; no actualiza fichas |
| Legajos con archivo y vencimiento | Funcional | Sin aviso de vencimiento ni antivirus |
| Permisos por disciplina | Funcional | Ver, inscribir y editar categorías. Buscar en el padrón exige permiso general |
| Portal de familias | Parcial | Ve fichas, pide inscripción y sube documentación; sin cuotas ni carnet |
| Auditoría | Funcional | Registro de sólo agregado, con pantalla |
| Cuotas, pagos, portería, caja, presupuesto, asistencia, agenda | Pendiente | Ver [ROADMAP](ROADMAP.md) |

## Pruebas ejecutadas
| Suite | Resultado |
|---|---|
| Unitarias e integración contra Postgres 17 local | 96 de 96 |
| Navegador (Chrome, 1280 px y 360 px) | 19 de 19 |
| Lint, tipos y build | Sin errores |

- **T01** (aislamiento entre clubes): cubierto en servicio, SQL directo, páginas, exportación y archivos.
- **T02** (tutor y otro menor o relación revocada): cubierto en base y navegador.
- **T03** (importar, repetir la importación, errores por fila): cubierto en servicio y navegador. Una planilla de 5.000 filas se importa en menos de 5 segundos en local.
- **T04** (familia Acosta): armado de socios, grupo e inscripciones. El cálculo de la cuota es de E3.
- **T21** (360 px, teclado, errores): parcial. Revisado con axe sin fallas y sin desborde en las pantallas de `responsive.spec.ts`. Falta prueba manual con lector de pantalla y corte de red.
- Control de las pruebas: al quitar a propósito el filtro de club, RLS de una tabla, el resguardo del último administrador o el bloqueo del cupo, las suites fallan.

## No probado
Rendimiento con muchos usuarios a la vez, restauración de backup, despliegue, Safari y Firefox, y Supabase alojado (sólo el local).
