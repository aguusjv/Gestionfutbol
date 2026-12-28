# Estado

Al 28/12/2026. Entrega actual: **E4 terminada en local**. No hay ambiente publicado, ni datos reales, ni servicios contratados.

| Área | Estado | Detalle |
|---|---|---|
| Ingreso, cierre y recuperación de contraseña | Funcional | El correo sólo sale al buzón local (Mailpit) |
| Clubes, invitaciones, roles y permisos | Funcional | El enlace de invitación se copia y se envía a mano |
| Datos, colores, escudo, sedes, disciplinas, temporadas | Funcional | Escudo generado; no se puede subir un logo propio |
| Personas y tutores | Funcional | Sin foto de la persona |
| Socios: alta, número, categoría, suspensión, baja, reingreso, historial | Funcional | |
| Grupo familiar con responsable de pago | Funcional | |
| Categorías deportivas, cupo, lista de espera, inscripciones | Funcional | La vacante liberada se asigna a mano, sin aviso automático |
| Importador CSV y XLSX | Funcional | Sólo crea personas y socios; no actualiza fichas |
| Legajos con archivo y vencimiento | Funcional | Sin aviso de vencimiento ni antivirus |
| Permisos por disciplina | Funcional | Ver, inscribir y editar categorías. Buscar en el padrón exige permiso general |
| Portal de familias | Funcional | Fichas, inscripción, documentación, deuda, recibos, aviso de transferencia y carnet. Sin pago en línea |
| Auditoría | Funcional | Registro de sólo agregado, con pantalla |
| Tarifas con vigencia, descuento por hermanos y becas | Funcional | Se cobra el mes entero: no hay opción de proporcional |
| Generación mensual de cuotas | Funcional | La inicia una persona; no hay tarea automática ni recordatorios |
| Pagos, imputación, saldo a favor, reversión y recibo PDF | Funcional | El recibo es interno, no fiscal |
| Transferencias informadas por la familia | Funcional | Tesorería las confirma a mano, contra la caja o contra un cobro sin identificar |
| Cajas: saldo inicial, ingresos, gastos con comprobante, transferencias y reversiones | Funcional | Proveedor como texto; sin ficha de proveedores ni sede por movimiento |
| Cobros sin identificar | Funcional | Al asignarlos no se vuelve a sumar la caja |
| Conciliación con extracto CSV o XLSX | Funcional | Un renglón contra un movimiento. No agrupa varios pagos en un depósito. Sin conexión con el banco |
| Cierre de caja con diferencia y reapertura | Funcional | Por caja; no hay un cierre único de todo el club |
| Informes de tesorería y exportación CSV | Funcional | Período, caja, concepto y disciplina. Sin XLSX ni PDF |
| Carnet con código y portería | Funcional | Necesita conexión: no funciona sin Internet |
| Pago en línea | Pendiente | E9, requiere cuenta de Mercado Pago |
| Presupuesto, aprobación de gastos, asistencia, agenda | Pendiente | Ver [ROADMAP](ROADMAP.md) |

## Pruebas ejecutadas
| Suite | Resultado |
|---|---|
| Unitarias e integración contra Postgres 17 local | 143 de 143 |
| Navegador (Chrome, 1280 px y 360 px) | 23 de 23 |
| Lint, tipos y build | Sin errores |

- **T01** (aislamiento entre clubes): cubierto en servicio, SQL directo, páginas, exportación y archivos.
- **T02** (tutor y otro menor o relación revocada): cubierto en base y navegador.
- **T03** (importar, repetir la importación, errores por fila): cubierto en servicio y navegador. Una planilla de 5.000 filas se importa en menos de 5 segundos en local.
- **T04** (familia Acosta, 28.800 con descuento) y **T05** (repetir la generación, también en paralelo): cubiertos en servicio y navegador. 3.000 socios se generan en pocos segundos en local.
- **T06** (pago parcial y total, caja una sola vez), **T07** (pagos simultáneos, repetidos y sobreimputación), **T08** (portería antes y después de pagar) y **T09** (recibos y cuenta sólo para quien corresponde): cubiertos.
- **T19** (exportación y cierre): los totales del CSV coinciden con los movimientos en servicio y navegador, respetan filtros y permisos, y se neutralizan las fórmulas.
- **Cierre simultáneo**: con gastos entrando al mismo tiempo, cada uno queda contado en el cierre o rechazado.
- **Extractos**: probados con archivos ficticios. Falta probar con extractos reales de cada banco, que pueden traer otros títulos.
- **Cámara**: probada en Chrome con un video simulado del código. Falta probarla con teléfonos y luz reales.
- **Lentitud corregida en el importador (venía de E2)**: en una base recién creada, 5.000 filas tardaban hasta 6 s porque la consulta comparaba todas las filas entre sí. Ahora tardan cerca de 2 s con la suite completa corriendo.
- **T21** (360 px, teclado, errores): parcial. Revisado con axe sin fallas y sin desborde en las pantallas de `responsive.spec.ts`. Falta prueba manual con lector de pantalla y corte de red.
- Control de las pruebas: al quitar a propósito el filtro de club, RLS de una tabla, el resguardo del último administrador, el bloqueo del cupo o los controles de sobreimputación, cuota duplicada, período cerrado o cobro ya asignado, las suites fallan.

## No probado
Rendimiento con muchos usuarios a la vez, restauración de backup, despliegue, Safari y Firefox, y Supabase alojado (sólo el local).
