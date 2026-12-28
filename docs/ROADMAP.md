# Etapas

Cada entrega es un corte usable y se cierra con sus pruebas. Los tiempos son de trabajo de Claude por entrega, estimados a partir de E0 y E1 (menos de una hora); no incluyen tus decisiones, la revisión ni la validación con un club.

| Entrega | Resultado | Se cierra con | Tiempo |
|---|---|---|---|
| **E0 y E1** ✓ | Base, clubes, cuentas, roles, personas, tutores | T01, T02, roles | Hecho |
| **E2** ✓ | Socios, grupo familiar, inscripciones con cupo, importador, legajos con archivos privados | T03, T04 (armado) | Hecho |
| **E3** | Tarifas, generación de cuotas, pagos, imputación, recibos, carnet y portería | T04 a T09 | 1 a 3 h |
| **E4** | Cajas, movimientos, conciliación, cierres, informes | T19 | 1 a 2 h |
| **E5** | Presupuesto, solicitudes, aprobaciones, pagos y rendición | T10 a T14 | 1 a 3 h |
| **E6** | Planteles, asistencia, partidos | T16 | 1 a 2 h |
| **E7** | Agenda, espacios, reservas, avisos | T15, T21 | 1 a 3 h |
| **E8** | Segundo factor, backups, monitoreo, endurecimiento | T17, T20, T21 | 1 a 2 h, más ensayo de restauración |
| **E9** | Mercado Pago de prueba, staging y piloto | T18 y lista previa a producción | Depende de cuentas y del club |

E2 y E3 completan P0, el recorrido de la familia Acosta. No se empieza E5 antes.

## Próximo: E3
1. Conceptos y tarifas con versiones y vigencia, por categoría de socio y categoría deportiva.
2. Generación mensual de cuotas: vista previa, confirmación y repetición sin duplicar.
3. Descuento por hermanos según el grupo familiar, becas y bonificaciones con motivo.
4. Pagos parciales, totales y familiares; imputación, reversión y recibo.
5. Caja mínima donde entra cada cobro.
6. Estado de cuenta en la ficha y en el portal.
7. Carnet con código y pantalla de portería, sin mostrar deuda ni datos de más.

## Decisiones del club que hacen falta
| Para | Pregunta | Supuesto si no hay respuesta |
|---|---|---|
| E3 | ¿Sobre qué se calcula el descuento por hermanos? 3.200 es el 10 % de los 32.000 totales o el 16 % de los 20.000 deportivos | 10 % del total, configurable por club |
| E3 | ¿Cuánta deuda frena el ingreso? | Política por club: umbral y días de gracia. En la demo, saldo cero |
| E3 | Alta o baja a mitad de mes, ¿se cobra entero o proporcional? | Mes entero, configurable |
| E3 | ¿Qué pasa con el acceso del tutor cuando la persona cumple 18? | Se avisa y decide el club |
| E8 | Hosting, proveedor de correo y su costo | Nada se contrata sin autorización |
