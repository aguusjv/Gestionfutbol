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
| 17 | El cupo lo decide la base, con la fila de la categoría bloqueada | Dos inscripciones simultáneas no pueden tomar el mismo lugar | Las altas de una misma categoría van de a una |
| 18 | Una inscripción suspendida conserva su lugar | Suspender no debería hacer perder la vacante | Para liberar el lugar hay que finalizarla |
| 19 | Desde la lista de espera se avanza a mano | El orden de llegada no siempre es el criterio del club | La lista muestra primero a quien llegó antes |
| 20 | El número de socio pertenece a la persona para siempre | Evita que un reingreso reciba el número de otro | Los números de las bajas no se reciclan |
| 21 | El grupo familiar no da acceso a datos | Pagar por alguien no es lo mismo que tenerlo a cargo | Se cargan por separado |
| 22 | El importador sólo crea; nunca modifica fichas | Una planilla vieja no debe pisar datos corregidos | Las diferencias se avisan y se corrigen a mano |
| 23 | El importador vuelve a evaluar al confirmar y crea sólo lo que mostró como nuevo | Entre la vista previa y la confirmación el padrón puede cambiar | Puede crear menos de lo anunciado; el resultado lo informa |
| 24 | De la planilla importada queda qué pasó con cada fila, no sus datos | Menos copias de datos personales | Para revisar un dato hay que volver al archivo original |
| 25 | Los legajos se entregan con un enlace de 60 segundos y descarga forzada | El depósito no es público y el navegador nunca ejecuta el archivo | Quien recibe el enlace puede usarlo durante ese minuto |
| 26 | El tipo de archivo se reconoce por su contenido | El nombre y lo que declara el navegador se pueden falsear | Sólo PDF, JPG y PNG |
| 27 | El entrenador ve la lista de su categoría por una función que no trae contactos ni documento | Menor exposición de datos de menores | Los contactos se piden a secretaría |
| 28 | El CI corre en todas las ramas | Se detectan fallas antes de unir a `main` | Más minutos de GitHub Actions |
| 29 | El descuento por hermanos y las becas no se suman: vale el mayor | Regla simple de explicar y sin cuotas negativas | Si un club quiere sumarlos hay que agregar la opción |
| 30 | El descuento se redondea al centavo en cada cuota | Cada cuota cierra sola y el recibo coincide | El total puede diferir un centavo de calcularlo sobre la suma |
| 31 | Se cobra el mes entero a quien estuvo activo antes de fin de mes | Es el supuesto acordado mientras el club no decida | No hay proporcional |
| 32 | La cuota social familiar se emite una vez, a nombre del responsable de pago | Es una deuda del grupo, no de cada integrante | Si el grupo cambia, rige desde la próxima generación |
| 33 | Una cuota por origen y mes, aunque cambie la tarifa | Evita cobrar dos veces al pasar de tarifa de disciplina a tarifa de categoría | Para corregir se anula y se vuelve a generar |
| 34 | La generación y el pago se confirman con la firma de lo que se mostró | Si algo cambió en el medio, no se asienta otra cosa | Hay que volver a revisar |
| 35 | La base escribe el movimiento de caja al registrar o revertir un pago | Nunca hay pago sin caja ni al revés | Lógica en disparadores |
| 36 | Los pagos de un club se registran de a uno | Recibos sin huecos y sin imputar dos veces la misma deuda | Límite de velocidad por club, no entre clubes |
| 37 | Anular una cuota pagada deja el dinero a favor | La plata entró; no se inventa una devolución | Devolver efectivo será un egreso de E4 |
| 38 | La transferencia informada por la familia no cambia el saldo | Sólo tesorería puede ver si entró | Un paso manual |
| 39 | El recibo se arma en PDF cuando se pide y no se guarda | Siempre refleja si fue revertido | Un cambio de nombre del club se ve en recibos viejos |
| 40 | El carnet lleva un código al azar, sin datos, que se puede anular | Perderlo no expone a nadie | Una captura de pantalla sirve hasta anularlo; portería ve nombre y año de nacimiento |
| 41 | Portería ve el motivo, nunca importes, y se vuelve a evaluar al registrar | Privacidad y estado al momento | Requiere conexión |
| 42 | Un club nuevo empieza frenando con cualquier deuda vencida | Es el supuesto de la demo | Se cambia en Reglas de ingreso |
| 43 | El importador desactiva los bucles anidados en su transacción | Con estadísticas viejas, Postgres elegía un plan cuadrático | Se revisa si la consulta cambia |
| 44 | Los movimientos que no son cuotas nacen de `cash_entries` y las transferencias de `cash_transfers`; ambos escriben el libro por disparador | Un solo libro, `cash_movements`, que nadie edita | Un tipo de movimiento nuevo requiere migración |
| 45 | Un cobro sin identificar suma en la caja al registrarse y se asigna con un pago vinculado que no mueve la caja | La plata se cuenta una vez, aunque se identifique después de un cierre | Revertir ese pago deja la plata sin identificar, no la saca de la caja |
| 46 | El cierre congela cada caja hasta una fecha y registra la diferencia como ajuste | El próximo cierre parte de lo contado y la diferencia queda explicada | El ajuste aparece aparte de ingresos y gastos |
| 47 | Reabrir necesita un permiso propio, que de fábrica sólo tiene administración | Quien cierra no debería poder deshacerlo solo | Se puede dar a otro rol |
| 48 | Una reversión lleva la fecha del día, no la del original | No cambia informes de períodos cerrados | El mes original sigue mostrando el importe |
| 49 | Si una caja queda en negativo se avisa, pero no se impide | Los movimientos no siempre se cargan en orden | Depende de que se revise el aviso |
| 50 | Conciliar en forma automática exige una única posibilidad de cada lado | Un par equivocado es peor que uno pendiente | Los importes repetidos se resuelven a mano |
| 51 | El extracto se lee por sus títulos, sin pantalla para elegir columnas | Menos pasos para el caso común | Un banco con otros títulos exige renombrarlos; se suman a la lista al conocerlos |
| 52 | La exportación rechaza filtros que no entiende; la pantalla los ignora | Ignorarlos bajaría más datos que los pedidos | — |
| 53 | Disponible, comprometido y pagado se calculan; no se guardan | No pueden quedar desfasados de los gastos y los pagos | Cada consulta suma |
| 54 | Todos los cambios de estado de un gasto pasan por una función de la base, que bloquea el gasto y el presupuesto | Dos aprobaciones a la vez no superan lo autorizado | Lógica en SQL |
| 55 | Aprobar reserva, pagar mueve la caja y rendir no mueve nada | Es la regla del brief y evita contar dos veces | La plata devuelta se carga como ingreso aparte |
| 56 | Administración no puede aprobar gastos de fábrica | Configurar el club no es autorizar gastos | Un club chico tiene que dar el permiso o el rol de comisión directiva |
| 57 | Nadie aprueba lo que pidió o rindió, y los dos aprobadores son personas distintas | Separación de funciones | Se puede desactivar por club, y queda registrado |
| 58 | El importe autorizado no se edita: se amplía o recorta con motivo | Queda la historia de quién autorizó qué | — |
| 59 | Un presupuesto es de una disciplina o de todo el club, sin partidas ni tabla de subcomisiones | La subcomisión es un rol limitado a su disciplina y varios presupuestos cumplen de partidas | Dos subcomisiones de la misma disciplina ven lo mismo |
| 60 | Un aporte es un cargo común atado al evento | Se cobra, se recibe y se revierte como cualquier cuota | Frena el ingreso en portería si vence, igual que una cuota |
| 61 | La subcomisión ve cuánto se juntó, no quién debe | Privacidad de las familias | El detalle lo consulta con tesorería |
| 62 | Tesorería puede pedir gastos, pero no aprobarlos | En la práctica carga servicios y facturas | Pide y paga la misma persona, con otra que aprueba en el medio |
| 63 | Entrenamientos y partidos comparten la tabla `activities` | Es la agenda única que después compite por espacios con las reservas | Hay columnas que sólo usan los partidos |
| 64 | Quien entrena organiza sólo las categorías que le asignaron (`category_coaches`); coordinación, toda la disciplina | Es el alcance que pide el brief (T16) | Hay que asignar a alguien antes de que pueda operar |
| 65 | El plantel sale de las inscripciones; la ficha deportiva cuelga de la inscripción | No hay dos listas que mantener, y camiseta y posición son por temporada | No hay planteles aparte dentro de una categoría |
| 66 | Sin marcar no es ausente: la asistencia sólo cuenta lo registrado y muestra sobre cuántas | Un porcentaje sin base clara engaña | Un entrenamiento sin lista no suma |
| 67 | Se guarda si alguien está disponible, nunca el motivo | Evita acumular datos de salud de menores | El motivo se habla en persona |
| 68 | La falta de documento avisa y no impide convocar; la inscripción suspendida sí impide | El sistema no decide aptitud médica | La decisión queda en quien convoca |
| 69 | La convocatoria y el resultado llevan número de versión | Si dos personas editan a la vez, la segunda se entera en lugar de pisar | Hay que actualizar la página |
| 70 | Con asistencia o resultado cargado no se cambia el horario ni se suspende | Lo registrado corresponde a esa fecha | Un error de fecha obliga a crear otra actividad |
| 71 | Una sola tabla de ocupación, escrita por disparadores, con una restricción que impide superposiciones | Es la única forma de que dos pedidos simultáneos no ganen los dos | No admite usos compartidos con cupo |
| 72 | Los horarios son semiabiertos: termina a las 19 y otro empieza a las 19 | Es lo que espera cualquiera | No hay tiempo de limpieza entre turnos |
| 73 | La reserva genera un cargo común por el total y la seña es el mínimo para confirmarla | Se cobra, se recibe y se revierte como una cuota | No hay un recibo aparte de "seña" |
| 74 | Las pendientes vencen al consultar o al querer ocupar ese horario | No depende de un proceso de fondo | El aviso de vencimiento sale cuando alguien mira o corre el proceso |
| 75 | Un pago posterior al vencimiento queda como saldo a favor | No se recupera un horario que pudo venderse | Lo resuelve la tesorería |
| 76 | Precio, seña y plazos se copian en la reserva | Cambiar las tarifas no cambia lo aceptado | — |
| 77 | Fuera de plazo se cobra un porcentaje fijado por espacio, tomado primero de lo pagado; la secretaría puede perdonarlo con motivo | Regla visible antes de reservar | — |
| 78 | "Completada" se calcula: es una confirmada que ya pasó | Evita un proceso que cambie estados | — |
| 79 | El portal muestra horarios ocupados sin decir por qué ni por quién; quien entrena ve "Reserva" sin nombre | Privacidad | Para saber quién es hace falta el permiso |
| 80 | Quien reserva sin ser del club se carga como persona del padrón | La deuda y el recibo necesitan un responsable | Un paso más para la secretaría |
| 81 | El aviso se guarda en la misma transacción que el hecho y el correo sale después desde una cola | No se pierde ni se avisa algo que no pasó | Puede repetirse ante un corte en el momento exacto del envío |
| 82 | Los avisos automáticos no llevan nombres, importes ni documentos | El correo lo puede leer otra persona | Hay que entrar para ver el detalle |
| 83 | Suspender o cambiar una serie avisa una sola vez | Veinte avisos iguales se ignoran | El texto habla de una fecha y remite a la agenda |
| 84 | El correo sale por un adaptador que sólo acepta un servidor local | No puede salir nada real por error | Sumar un proveedor es una decisión de costo |
| 85 | Los procesos de fondo se llaman por una ruta con clave, y sus funciones rechazan cualquier sesión | Sirve con cualquier programador | La clave hay que rotarla como cualquier otra |
| 86 | El segundo factor es obligatorio si alguno de los roles tiene un permiso marcado como sensible, en cualquier club | Sigue al permiso y no al nombre del rol, que cada club puede cambiar | Portería, entrenadores, subcomisión y familias lo activan sólo si quieren |
| 87 | Se usa una aplicación de códigos, no SMS | No tiene costo y no depende de la línea telefónica | Hay que instalar una aplicación |
| 88 | Códigos de respaldo propios, guardados con hash | Los de Supabase están en modo experimental | Usar uno obliga a configurar el teléfono de nuevo |
| 89 | Un club no puede quitar el segundo factor de una cuenta que también entra a otro | Bajaría la seguridad del otro club | Esa persona depende de sus códigos o de la plataforma |
| 90 | Cada pedido confirma en la base que la sesión siga abierta | Un JWT copiado servía hasta una hora después de cerrar la sesión | Una consulta más por pedido |
| 91 | El seed trae el segundo factor activo con una clave pública local; `pnpm code` muestra el código | Se prueba el flujo real, sin un modo que lo saltee | Un paso más al entrar en local |
| 92 | La copia es un solo archivo cifrado con base, roles y archivos | Se verifica y se mueve entera | Se arma completa cada vez; con muchos archivos habrá que hacerla incremental |
| 93 | El ensayo restaura en un servidor nuevo y descartable | Una copia que nunca se restauró no es una copia | Necesita Docker |
| 94 | Los errores se guardan agrupados por hora, con clase y ruta pero sin mensaje | El mensaje puede traer datos personales | Para el detalle hay que ir al registro del servidor |
| 95 | Alertas propias en la base, sin contratar un servicio de monitoreo | Costo cero y sin mandar datos afuera | No reemplaza un control externo de disponibilidad |
| 96 | Si no hay respuesta del servidor se dice que no se sabe si se guardó | Decir "falló" invitaría a cargar dos veces | La persona tiene que revisar antes de repetir |
| 97 | Un módulo apagado quita sus permisos en una sola vista (`effective_permissions`), que usan servicio, RLS y pantallas | No hay que acordarse de controlar el plan en cada función | Un permiso nuevo tiene que declarar su módulo |
| 98 | Al bajar de plan nada se borra: lo que sobra se oculta y un límite superado sólo impide sumar | Perder datos por un cambio comercial sería inaceptable | Un club puede quedar por encima de su límite |
| 99 | Los planes no tienen precio y el único real es "Completo" | El brief pide no inventarlos | El abono se acuerda y se cobra por fuera |
| 100 | Mercado Pago por OAuth de cada club y Checkout Pro sobre la API de Orders | El dinero va directo a la cuenta del club y la familia carga su tarjeta en Mercado Pago | Cada club tiene que tener cuenta propia y autorizarla |
| 101 | El adaptador habla con un simulador local en otro proceso y rechaza cualquier dirección que no sea local | Se prueban firma, red, reintentos y desorden reales sin credenciales ni dinero | Coincide con la documentación, no con el servicio: hay que repetir todo con credenciales de prueba |
| 102 | Notificación, regreso, devolución y control periódico consultan la orden y pasan por una sola función, `apply_online_order` | Repetir o desordenar no cambia el resultado | Una consulta más por aviso |
| 103 | El club sale de la cuenta que cobró, no de la referencia ni de la dirección | Una orden ajena no puede acreditar | Una cuenta de Mercado Pago sirve a un solo club |
| 104 | Importe, moneda o total pagado distintos no acreditan: quedan en revisión | Es dinero ajeno; lo decide una persona | La familia espera a tesorería |
| 105 | La cuota se cancela por el total y la comisión y las retenciones van como gastos de la misma caja | La familia no debe por lo que cobra el proveedor y la caja coincide con la cuenta | Dos movimientos más por pago |
| 106 | Un pago en línea no se carga ni se revierte a mano | El sistema diría algo distinto de lo que pasó en la cuenta | Las devoluciones se piden desde "Pago en línea" |
| 107 | Una devolución parcial hecha en Mercado Pago avisa y no reparte sola | No se sabe a qué cuota corresponde | Tesorería la carga y la marca revisada |
| 108 | Las autorizaciones se guardan cifradas con una clave que no está en la base | Una copia robada no permite cobrar ni devolver | Si se pierde la clave, cada club vuelve a conectar |
| 109 | La puesta en marcha se deduce de lo cargado y usa los mismos formularios de cada pantalla | Se retoma sin guardar un estado aparte ni duplicar reglas | Un paso queda hecho con un solo elemento cargado |
| 110 | La demo gratuita es una sola imagen con todo adentro, pensada para el plan gratis de Render | Abre con un enlace común, no cuesta y no obliga a pausar otros proyectos. Antes se probó GitHub Codespaces y resultó demasiado técnico | Se duerme sin uso y pierde los cambios. No es un ambiente de producción: la base va adentro y sin escritura segura |
| 111 | Las direcciones que usa el navegador se separan de las del servidor (`SUPABASE_PUBLIC_URL`, `PAYMENTS_PUBLIC_URL`) | En la demo todo entra por un solo puerto | Dos variables más, vacías fuera de la demo |
| 112 | La demo usa el servicio de cuentas real de Supabase y un reemplazo mínimo del depósito de archivos | El ingreso y el segundo factor son los de verdad, y todo entra en 512 MB | El reemplazo sólo cubre subir, borrar y descargar con enlace firmado |
| 113 | La página de inicio de la demo entra a cada cuenta con un toque | Probar no puede depender de copiar claves ni códigos | Vive en `scripts/cloud.ts`, fuera de la aplicación: el producto no tiene ese atajo |
