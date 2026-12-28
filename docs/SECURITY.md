# Seguridad y privacidad

## Barreras vigentes
| Amenaza | Defensa | Prueba |
|---|---|---|
| Acceso a otro club por ID o slug | Pertenencia en servidor, RLS, FKs compuestas | `isolation.*` |
| Tutor que mira a otro menor | Sólo tutorías verificadas, vigentes y no revocadas | `guardians.test.ts` |
| Olvidar un permiso en el código | RLS niega por defecto; `app_server` no puede saltearla | `database.test.ts` |
| Escalar privilegios | Nadie cambia su acceso ni un rol propio; rol administrador bloqueado | `roles.test.ts` |
| Club sin administrador | Disparador que serializa bajas simultáneas | `roles.test.ts` |
| Robo de invitación | Token de 256 bits guardado con hash, un uso, 7 días, atado al correo | `invitations.test.ts` |
| Operador curioso | Sin funciones que devuelvan personas; no puede integrar un club | `invitations.test.ts` |
| Fuerza bruta | 10 ingresos por correo cada 15 minutos | `isolation.spec.ts` |
| XSS y robo de sesión | CSP con nonce, cookie httpOnly y SameSite=Lax | `isolation.spec.ts` |
| CSRF | Control de origen de las acciones de Next.js y SameSite | `seguridad.spec.ts` |
| Fórmulas en CSV | Apóstrofo delante de `= + - @` | `lib.test.ts` |
| Legajo ajeno | Depósito privado sin políticas, autorización por fila, enlace de 60 segundos, apertura auditada | `documents.test.ts`, `padron.spec.ts` |
| Archivo disfrazado o planilla que explota en memoria | Tipo por contenido, 4 MB por legajo, 2 MB y 5.000 filas por planilla, tamaño descomprimido controlado | `documents.test.ts`, `imports.test.ts` |
| Sobrecupo por altas simultáneas | Categoría bloqueada en la base | `enrollments.test.ts` |
| Familia que aprueba su propio pedido | Políticas separadas para pedir y para gestionar | `enrollments.test.ts` |
| Entrenador que mira otra disciplina | Permisos con alcance en RLS y función de lista sin contactos | `enrollments.test.ts`, `padron.spec.ts` |
| Cobro duplicado o imputado de más | Clave de idempotencia, bloqueo por club y control en la base | `billing.test.ts`, `cuotas.spec.ts` |
| Alterar o borrar un pago | Sólo se revierte una vez, con motivo y contrapartida | `billing.test.ts` |
| Familia que se acredita un pago | El aviso queda pendiente hasta que tesorería lo confirma | `billing.test.ts`, `cuotas.spec.ts` |
| Portería que ve deudas o documentos | Funciones que devuelven resultado y motivo, sin importes | `billing.test.ts`, `cuotas.spec.ts` |
| Carnet copiado o de otro club | Código al azar, anulable y válido sólo en su club | `billing.test.ts`, `cuotas.spec.ts` |
| Cambiar una caja ya cerrada | Control en la base, con bloqueo contra cierres simultáneos; reapertura con permiso y motivo | `treasury.test.ts`, `tesoreria.spec.ts` |
| Gastar sin autorización o por encima del presupuesto | Los estados sólo cambian en `app.move_expense`; pago y aprobación con bloqueo; quien pide no aprueba | `expenses.test.ts`, `gastos.spec.ts` |
| Subcomisión que mira gastos de otra disciplina o deudas de familias | RLS por disciplina; los aportes se le muestran sólo en total | `expenses.test.ts`, `gastos.spec.ts` |
| Quien entrena y toca otra categoría | `my_teams()` en servicio y RLS | `teams.test.ts`, `planteles.spec.ts` |
| Familia que mira asistencia o convocatoria de otros chicos | RLS por persona a cargo | `teams.test.ts` |
| Contar dos veces un cobro | Un solo pago vigente por cobro y un solo renglón del extracto por movimiento | `treasury.test.ts` |
| Dos reservas en el mismo horario, o encima de un entrenamiento | Restricción de exclusión en la base sobre una ocupación única | `facilities.test.ts`, `reservas.spec.ts` |
| Cambiar precio, seña o estado de una reserva | La tabla no se escribe directo: sólo por funciones que validan permiso y plazo | `facilities.test.ts` |
| Familia que averigua quién usa una cancha | El portal recibe sólo intervalos ocupados | `facilities.test.ts` |
| Escribirle a quien no corresponde | La base calcula los destinatarios y valida el alcance de quien publica | `notifications.test.ts` |
| Leer o disparar la cola de correos de otros clubes | Las funciones de fondo rechazan sesiones; la ruta exige una clave y sin ella responde 404 | `notifications.test.ts`, `reservas.spec.ts` |
| Contraseña robada de una cuenta sensible | Segundo factor obligatorio, comprobado en el servidor en cada página, acción y descarga | `security.test.ts`, `seguridad.spec.ts` |
| Usar el correo robado para saltearse el segundo factor | La recuperación de contraseña también pide el código | `seguridad.spec.ts` |
| Cookie copiada después de cerrar la sesión | La sesión se confirma en la base en cada pedido | `security.test.ts`, `seguridad.spec.ts` |
| Quitar el segundo factor a otra persona | Con permiso, motivo, registro y sólo si la cuenta es exclusiva del club | `security.test.ts` |
| Descarga masiva o prueba de códigos de carnet al azar | 120 descargas y 600 consultas de portería por cuenta cada 10 minutos | Sin prueba propia |
| Copia de seguridad robada o alterada | Cifrado autenticado con clave aparte | `backup.test.ts` |
| Aviso de pago falso, repetido o desordenado | Firma HMAC, aviso único y consulta directa de la orden; el cuerpo no se cree | `online.test.ts`, `pagos.spec.ts` |
| Acreditar con el pago de otro club, otra orden u otro importe | El club sale de la cuenta que cobró; se cotejan orden, moneda, total y pagado | `online.test.ts` |
| Volver del navegador diciendo "pagado" | La página muestra lo que responde el servidor | `online.test.ts`, `pagos.spec.ts` |
| Conectar la cuenta de otro o robar una autorización | Pedido de un solo uso, 10 minutos, atado a la persona, con PKCE | `online.test.ts` |
| Leer las autorizaciones de Mercado Pago | Cifrado AES-256-GCM con clave fuera de la base; la aplicación no puede leer la columna | `online.test.ts` (unitaria e integración) |
| Usar un módulo o superar un límite que el plan no da | Permisos efectivos y disparadores en la base | `plans.test.ts` |
| Alterar la auditoría | Disparador que rechaza cambios y borrados | `roles.test.ts` |

La aplicación se conecta con `app_server`, no con `postgres`. El esquema `app` no se expone por la API de Supabase.

## Riesgos aceptados y pendientes
1. **Correo no comprobado al aceptar una invitación.** Quien tiene el enlace crea la cuenta con ese correo. Se corrige al enviar las invitaciones por correo. Obligatorio antes del piloto.
2. **Un código del teléfono puede repetirse** dentro del minuto en que vale: Supabase Auth no lo descarta al usarlo. Hace falta también la contraseña.
3. **Quien ya tiene la contraseña de una cuenta sensible sin configurar** puede configurar su propio teléfono. En Usuarios se ve a quién le falta.
4. **Bloqueo por intentos:** alguien puede bloquear 15 minutos el ingreso de un correo ajeno. Se revisa con captcha antes del piloto.
5. **IP real:** configurar `TRUSTED_PROXY_HOPS` según el hosting. Con 0 no se limita por IP.
6. **Acceso de soporte** temporal, con motivo y registro: no existe todavía; el operador no tiene ninguna vía.
7. **Retención y borrado** de datos personales: falta definir la política con asesoría legal.
8. **Los archivos no pasan por un antivirus.** Se limita el tipo y se fuerza la descarga. Hace falta un análisis antes de recibir archivos reales.
9. **El permiso de ver legajos es para todos los tipos.** Si el club carga aptos médicos, conviene separar ese permiso antes del piloto.
10. **Las funciones de fondo confían en el servidor.** Las llama `app_server` sin usuario; si se filtrara esa conexión, podría leer correos en cola.
11. **Un carnet compartido por captura funciona** hasta que se anule. Portería tiene que comparar nombre y edad.
12. **Al pagar en línea, el correo y el documento de quien paga van a Mercado Pago**, que los pide. Tiene que figurar en la política de privacidad.
13. **La fecha de la firma no limita su antigüedad**, porque Mercado Pago reintenta durante días. Repetir un aviso viejo sólo provoca otra consulta.

## Antes de datos reales
Invitaciones por correo, ensayo de restauración en el servicio contratado, control externo de disponibilidad, revisión de permisos con el club, política de privacidad y retención revisadas por un profesional, y contrato con el club. Este documento no certifica cumplimiento normativo.
