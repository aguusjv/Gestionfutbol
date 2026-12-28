# Estado

Al 28/12/2026. Entrega actual: **E9, parte local, terminada**: planes, alta guiada y pago en línea simulado. No hay ambiente publicado, ni datos reales, ni servicios contratados.

| Área | Estado | Detalle |
|---|---|---|
| Ingreso, cierre y recuperación de contraseña | Funcional | El correo sólo sale al buzón local (Mailpit) |
| Segundo factor con aplicación de códigos | Funcional | Obligatorio para administración, secretaría, tesorería, comisión, auditoría y plataforma. Con códigos de respaldo |
| Copias cifradas y ensayo de restauración | Parcial | Funcionan en local, a mano. Faltan el servicio contratado y programarlas |
| Registro de errores, estado del sistema y alertas | Parcial | Funcionan en local. El correo de alerta sale al buzón de prueba. Falta un control externo |
| Clubes, invitaciones, roles y permisos | Funcional | El enlace de invitación se copia y se envía a mano |
| Datos, colores, escudo, sedes, disciplinas, temporadas | Funcional | Escudo generado; no se puede subir un logo propio |
| Personas y tutores | Funcional | Sin foto de la persona |
| Socios: alta, número, categoría, suspensión, baja, reingreso, historial | Funcional | |
| Grupo familiar con responsable de pago | Funcional | |
| Categorías deportivas, cupo, lista de espera, inscripciones | Funcional | La vacante liberada se asigna a mano, sin aviso automático |
| Importador CSV y XLSX | Funcional | Sólo crea personas y socios; no actualiza fichas |
| Legajos con archivo y vencimiento | Funcional | Sin aviso de vencimiento ni antivirus |
| Permisos por disciplina | Funcional | Ver, inscribir y editar categorías. Quien entrena organiza sólo las que tiene a cargo, aunque ve todas las de su disciplina. Buscar en el padrón exige permiso general |
| Portal de familias | Funcional | Fichas, inscripción, documentación, deuda, recibos, aviso de transferencia y carnet. Pago en línea simulado |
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
| Presupuestos por disciplina o de todo el club, con ampliaciones y recortes | Funcional | Sin partidas dentro de un presupuesto: se crean varios |
| Gastos: pedido, observación, aprobación, rechazo, liberación y pago en partes | Funcional | Uno o dos aprobadores según importe. Proveedor como texto; un gasto no se reparte entre disciplinas |
| Rendición con comprobantes y expediente en PDF | Funcional | El PDF resume el recorrido; los archivos adjuntos se bajan aparte. La plata que sobra y vuelve se carga como ingreso en Tesorería |
| Viajes y eventos con aportes de familias | Funcional | Se piden por categoría y por un importe igual para todos; para excluir a alguien se anula su cargo |
| Avisos de gastos para aprobar y sus respuestas | Funcional | En la bandeja y por correo. El gasto aprobado para pagar sólo se ve en Inicio |
| Planteles: camiseta, posiciones, disponibilidad y descarga CSV | Funcional | Sin pierna hábil, trayectoria ni sanciones con fecha |
| Entrenamientos, únicos o semanales, con asistencia | Funcional | El porcentaje cuenta sólo entrenamientos con lista tomada. Necesita conexión |
| Partidos: convocatoria, resultado, minutos, tantos y tarjetas | Funcional | Resultado interno, no oficial. Totales por jugador, sin minuto a minuto. No se convoca a alguien de otra categoría |
| Documento exigido para jugar | Funcional | Uno por categoría. Avisa y deja decidir; no certifica aptitud |
| Agenda deportiva y agenda en el portal | Funcional | El cambio o la suspensión se avisa a la familia |
| Espacios: horario, precios, seña, plazos y bloqueos | Funcional | Un tramo horario por día. La capacidad es informativa: no hay clases con cupo ni canchas que se dividen en dos |
| Ocupación única | Funcional | Entrenamientos, partidos, reservas y bloqueos no se pueden pisar. Lo impide la base |
| Reservas del club: únicas o semanales, cambio, cancelación y ausencia | Funcional | La serie se cancela de a una. Si quien reserva no es del club, se lo carga antes en el padrón |
| Reservas desde el portal | Funcional | A nombre propio y de a una. La seña se paga en el club o informando la transferencia; el cargo también se puede pagar en línea (simulado) |
| Calendario por día, semana y mes | Funcional | Con filtros. El mes muestra cantidades; no se arrastra para mover |
| Comunicados por club, equipo, sede, disciplina, categoría o familia | Funcional | Sin adjuntos ni programación. Informa a cuántos no llega por no tener cuenta |
| Avisos en la aplicación y preferencias de correo | Funcional | Reservas, cambios de agenda, cuotas por vencer y gastos |
| Envío de correos | Simulado | Con cola y reintentos, pero sale sólo al buzón de prueba local. Un proveedor real requiere autorización |
| Procesos de fondo | Parcial | `pnpm jobs` los corre a mano o cada 30 segundos. Falta el programador del hosting. Las reservas vencen igual sin él |
| Carnet con código y portería | Funcional | Necesita conexión: no funciona sin Internet |
| Pago en línea con Mercado Pago | Simulado | El recorrido completo funciona contra un simulador local. Nunca habló con Mercado Pago ni mueve dinero. Faltan credenciales de prueba y repetir todo contra el servicio |
| Devoluciones, contracargos, comisión y retenciones de esos pagos | Simulado | La devolución desde el sistema es total. Los porcentajes del simulador (4 % y 1 %) son inventados |
| Módulos y límites por plan | Funcional | Cortan pantallas, servicios y base sin borrar datos. Sin precios ni cobro del abono. "Esencial (ejemplo)" existe sólo en los datos de prueba |
| Puesta en marcha guiada | Funcional | Siete pasos que se retoman. No configura espacios, presupuestos ni pago en línea |

## Demo gratuita
Parcial. Funciona como imagen local limitada a 512 MB y 0,1 de procesador, igual que el plan gratis de Render: arranca en unos 16 segundos y usa cerca de 230 MB. Se probó con un navegador el ingreso de los nueve roles, generar cuotas, conectar y pagar con el simulador, bajar el recibo, subir y descargar un documento, y recuperar la contraseña. Todavía no está publicada: falta la cuenta de Render.

## Pruebas ejecutadas
| Suite | Resultado |
|---|---|
| Unitarias e integración contra Postgres 17 local | 257 de 257 |
| Navegador (Chrome, 1280 px y 360 px) | 37 de 37 |
| Lint, tipos y build | Sin errores |

- **T01** (aislamiento entre clubes): cubierto en servicio, SQL directo, páginas, exportación y archivos.
- **T02** (tutor y otro menor o relación revocada): cubierto en base y navegador.
- **T03** (importar, repetir la importación, errores por fila): cubierto en servicio y navegador. Una planilla de 5.000 filas se importa en menos de 5 segundos en local.
- **T04** (familia Acosta, 28.800 con descuento) y **T05** (repetir la generación, también en paralelo): cubiertos en servicio y navegador. 3.000 socios se generan en pocos segundos en local.
- **T06** (pago parcial y total, caja una sola vez), **T07** (pagos simultáneos, repetidos y sobreimputación), **T08** (portería antes y después de pagar) y **T09** (recibos y cuenta sólo para quien corresponde): cubiertos.
- **T10** (aprobar reserva y no mueve la caja), **T11** (pagar en partes y rendir sin mover la caja), **T12** (aprobaciones simultáneas), **T13** (cancelar antes y después de un pago parcial) y **T14** (cobrar un aporte de 15.000 baja la deuda, sube la caja y no cambia el presupuesto): cubiertos en servicio con los importes del caso B del brief. T10 y T11 también en navegador.
- **Gastos simultáneos**: dos aprobaciones, dos pagos o un recorte y una aprobación a la vez nunca superan el presupuesto ni lo aprobado.
- **T16** (quien entrena no edita otra categoría y sí la suya): cubierto en servicio, SQL directo y navegador.
- **Deportes en simultáneo**: dos personas pasan lista sin borrarse, un número de camiseta no se repite, una convocatoria vieja no pisa a la nueva y dos series iguales no se duplican.
- **T15** (reserva simultánea): de cuatro reservas a la vez entra una y las otras no dejan cargo; un entrenamiento, un partido o un bloqueo tampoco entran. Cubierto en servicio y navegador. El rechazo explica y propone otro horario u otro espacio.
- **Reservas**: seña parcial y total, vencimiento con dinero ya pagado, pago tardío, cancelación en plazo, fuera de plazo y repetida, precio cambiado, y datos de dos clubes.
- **T18** (notificación repetida, inválida o desordenada): cubierto **contra el simulador**, en servicio y navegador. Diez avisos simultáneos acreditan una vez; una firma falsa responde 401; otro importe, moneda, cuenta u orden no acredita; un estado viejo no deshace un pago; si el aviso se pierde o el proveedor no responde, el control periódico lo recupera.
- **Bloqueo encontrado y corregido en esta etapa**: con avisos simultáneos, dos transacciones se trababan entre sí y una respondía error. No duplicaba dinero, pero dependía del reintento.
- **Planes**: módulo apagado en servicio, SQL, permisos por disciplina y portal; tope de socios con seis altas a la vez y con una carga masiva.
- **Puesta en marcha**: recorrido con abandono y regreso, en 1280 y 360 px.
- **Cola de correos**: tres procesos a la vez no repiten un envío; cinco errores lo dejan como fallido. Si el servidor se corta justo después de enviar, ese correo puede repetirse.
- **T19** (exportación y cierre): los totales del CSV coinciden con los movimientos en servicio y navegador, respetan filtros y permisos, y se neutralizan las fórmulas.
- **Cierre simultáneo**: con gastos entrando al mismo tiempo, cada uno queda contado en el cierre o rechazado.
- **Extractos**: probados con archivos ficticios. Falta probar con extractos reales de cada banco, que pueden traer otros títulos.
- **Cámara**: probada en Chrome con un video simulado del código. Falta probarla con teléfonos y luz reales.
- **Lentitud corregida en el importador (venía de E2)**: en una base recién creada, 5.000 filas tardaban hasta 6 s porque la consulta comparaba todas las filas entre sí. Ahora tardan cerca de 2 s con la suite completa corriendo.
- **T17** (comprobante privado y enlace vencido): cubierto en servicio.
- **T20** (restaurar una copia): cubierto en local con 65.858 filas y 2 archivos; tiempos en `OPERATIONS.md`. No se probó en un servicio alojado.
- **Segundo factor**: alta obligatoria, código equivocado, respaldo de un solo uso, baja por quien administra, recuperación de contraseña y bloqueo de páginas y descargas hasta completarlo.
- **Sesión**: cerrarla invalida en el acto una cookie copiada. Una acción enviada desde otro sitio se rechaza.
- **Corte de red**: al guardar sin conexión avisa, conserva lo escrito y permite reintentar. Probado en el alta de personas; los demás formularios usan el mismo componente.
- **T21** (360 px, teclado, errores): parcial. Una reserva completa se hizo sólo con teclado. Revisado con axe sin fallas y sin desborde en las pantallas de `responsive.spec.ts`. Falta la prueba manual con lector de pantalla.
- Control de las pruebas: al quitar a propósito la firma de los avisos, el control de importe o de orden de un pago en línea, el filtro de club, RLS de una tabla, el resguardo del último administrador, el bloqueo del cupo o los controles de sobreimputación, gasto aprobado por quien lo pidió, presupuesto excedido, pago de más, categoría a cargo, número de camiseta, espacio ocupado, turno de la cola de correos, sesión cerrada, segundo factor en las descargas o de otro club, cuota duplicada, período cerrado o cobro ya asignado, las suites fallan.

## No probado
Mercado Pago real o con credenciales de prueba: en particular, de dónde salen la comisión y las retenciones es una lectura de su documentación. Rendimiento con muchos usuarios a la vez, restauración en un servicio alojado, despliegue, Safari y Firefox, y Supabase alojado (sólo el local).
