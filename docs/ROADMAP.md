# Etapas

Cada entrega es un corte usable y se cierra con sus pruebas. Los tiempos son de trabajo de Claude por entrega, estimados a partir de E0 y E1 (menos de una hora); no incluyen tus decisiones, la revisión ni la validación con un club.

| Entrega | Resultado | Se cierra con | Tiempo |
|---|---|---|---|
| **E0 y E1** ✓ | Base, clubes, cuentas, roles, personas, tutores | T01, T02, roles | Hecho |
| **E2** ✓ | Socios, grupo familiar, inscripciones con cupo, importador, legajos con archivos privados | T03, T04 (armado) | Hecho |
| **E3** ✓ | Tarifas, generación de cuotas, pagos, imputación, recibos, carnet y portería | T04 a T09 | Hecho |
| **E4** ✓ | Cajas, movimientos, conciliación, cierres, informes | T19 | Hecho |
| **E5** ✓ | Presupuestos, solicitudes, aprobaciones, pagos, rendición y aportes | T10 a T14 | Hecho |
| **E6** ✓ | Planteles, entrenamientos con asistencia, partidos | T16 | Hecho |
| **E7** ✓ | Espacios, reservas, calendario, comunicados y avisos | T15, T21 en parte | Hecho |
| **E8** ✓ | Segundo factor, backups, monitoreo, endurecimiento | T20, T21 | 1 a 2 h, más ensayo de restauración |
| **E9, local** ✓ | Planes y límites, alta guiada y pago en línea contra un simulador | T18 simulado | Hecho |
| **E10** | Ambiente publicado, correo real, Mercado Pago con credenciales de prueba y piloto | T18 real y lista previa a producción | Depende de cuentas y del club |

E2 y E3 completan P0, el recorrido de la familia Acosta.

## Próximo: E10
Nada de esto empieza sin autorización y cuentas propias:
1. Elegir hosting y proveedor de correo, y publicar un ambiente de prueba con datos ficticios.
2. Repetir ahí el ensayo de restauración, programar procesos y copias, y sumar un control externo.
3. Invitaciones por correo, que además confirman la dirección.
4. Mercado Pago con credenciales de prueba: habilitar el adaptador real, repetir T18, y confirmar comisión, retenciones y campos obligatorios del pagador.
5. Prueba manual con lector de pantalla, teléfonos reales, Safari y Firefox.
6. Definir planes y precios, y piloto.

## Decisiones del club que hacen falta
| Para | Pregunta | Supuesto si no hay respuesta |
|---|---|---|
| E3 | ¿Sobre qué se calcula el descuento por hermanos? 3.200 es el 10 % de los 32.000 totales o el 16 % de los 20.000 deportivos | 10 % del total, configurable por club |
| E3 | ¿Cuánta deuda frena el ingreso? | Política por club: umbral y días de gracia. En la demo, saldo cero |
| E3 | Alta o baja a mitad de mes, ¿se cobra entero o proporcional? | Mes entero. La opción proporcional todavía no existe |
| E3 | ¿Qué pasa con el acceso del tutor cuando la persona cumple 18? | Se avisa y decide el club |
| E5 | ¿Quién aprueba los gastos y desde qué importe hacen falta dos personas? | Aprueba comisión directiva; nadie aprueba lo que pidió. Alcanza con una persona hasta que el club fije un importe en Reglas. En la demo, dos desde 500.000 |
| E6 | ¿Quien entrena puede ver todas las categorías de su disciplina o sólo las suyas? | Ve todas las de su disciplina, sin contactos ni deuda, y organiza sólo las suyas |
| E7 | ¿Cuánto cobrar de seña y por cancelar tarde? | Lo fija el club en cada espacio. En la demo, 50 % |
| E10 | ¿Qué planes, con qué módulos, límites y precios? | Todos los clubes en "Completo", sin límite ni precio |
| E10 | Hosting, proveedor de correo y su costo | Nada se contrata sin autorización |
