# BRIEF MAESTRO — SaaS de gestión integral de clubes deportivos
**Versión 2.0 · 27 de diciembre de 2026 · Argentina**  
**Destinatario:** Claude Code / equipo de desarrollo  
**Nombre de trabajo:** Gestión Clubes (provisional; no adoptar nombres de competidores)  
**Estado:** especificación de producto y plan de implementación; no implica que exista un producto operativo.

---

## 0. Instrucción de trabajo para Claude Code

Actuá como un equipo senior de producto, arquitectura, diseño UX/UI, desarrollo full-stack, QA, seguridad y DevOps. Tu objetivo es entregar un SaaS comercial real, no una maqueta de dashboard. Trabajá en español rioplatense para documentación y explicaciones; código con nombres consistentes, preferentemente en inglés. Implementá de forma incremental, con datos persistentes, permisos reales, migraciones, tests y documentación reproducible.

- Si ya existe un repositorio, inspeccioná primero `README`, `CLAUDE.md`, package manifests, rutas, migraciones, estado Git, autenticación y pruebas. No borres ni reconstruyas lo existente sin una justificación concreta. No modifiques archivos ajenos al alcance.
- Si es un repositorio vacío, proponé el plan y creá la base indicada en este documento. No supongas que el prototipo HTML anterior es la aplicación de producción.
- Conservá las prioridades de este brief. Diferenciá hecho, supuesto, funcional, parcial, simulado y pendiente. Nunca presentes botones ficticios como funcionalidad final.
- Antes de adoptar servicios que generen costos, acceder a datos reales, desplegar a producción o crear recursos externos, pedí autorización; mientras tanto ejecutá localmente con datos ficticios y adaptadores de prueba.
- Hacé decisiones reversibles sin frenar por detalles visuales. Consultá sólo decisiones que cambien alcance, arquitectura, modelo financiero, reglas del club o gastos.
- Al terminar cada entrega: explicá archivos modificados, comandos exactos para correr, usuarios de prueba locales, pasos de verificación, pruebas realmente ejecutadas, resultados y bloqueos. Actualizá `docs/STATUS.md` y `docs/DECISIONS.md`.
- No generes un repositorio gigante de una sola vez. Avanzá por cortes verticales completos; cada uno debe ser usable y verificable. No declares terminado un flujo sólo porque el frontend compila.

### Entregables de arranque
1. Inventario del estado real del repo (o confirmación de proyecto nuevo).
2. `docs/PRODUCT.md`, `docs/ARCHITECTURE.md`, `docs/DATA_MODEL.md`, `docs/SECURITY.md`, `docs/ROADMAP.md`, `docs/STATUS.md`.
3. `CLAUDE.md` breve con comandos, convenciones, límites de seguridad y definición de terminado.
4. Base navegable responsive, entorno local, migraciones, autenticación, tenants y seed con dos clubes.
5. Primer recorrido P0: familia → inscripción → deuda → pago → actualización de cuenta y portería. Implementarlo completo antes de dispersarse con otros módulos.

## 1. Visión y propuesta comercial

Construir una plataforma web SaaS argentina para administrar integralmente clubes de fútbol y clubes sociales/deportivos multideporte. Fútbol es el vertical inicial por proximidad comercial, pero la arquitectura no deberá limitarse a inferiores ni a fútbol. Debe servir a clubes barriales, de liga, de ascenso, escuelas deportivas y asociaciones con diferentes sedes. Academias y complejos sin socios serán segmentos futuros.

**Propósito:** reemplazar planillas dispersas, cuadernos, chats, calendarios y comprobantes aislados con una fuente única y trazable para secretaría, comisión directiva, tesorería, disciplinas, entrenadores, portería y familias.

**Propuesta de valor:** administrar socios, cuotas, deportes, planteles, instalaciones y caja desde un solo lugar, sabiendo cuánto puede gastar cada disciplina antes de aprobar una compra y pudiendo rendirla después.

**Diferencial a validar, no exclusividad demostrada:** circuito integral de subcomisiones que conecta presupuesto autorizado, solicitud, aprobaciones, compromiso, pago, aportes de familias y rendición. Los competidores ya tienen partes importantes de estos procesos; la ventaja deberá demostrarse en una prueba real de punta a punta.

### Cliente ideal inicial
- Club barrial o de liga con 100–1.500 socios (rango de segmentación tentativo), una o más disciplinas, tesorería y responsables deportivos.
- Usa Excel, transferencias bancarias, efectivo y WhatsApp; puede tener otra plataforma parcial.
- Comprador: presidente, administrador o comisión directiva. Usuarios cotidianos: secretaria, tesorero, coordinador, entrenador y portero; usuarios externos: socios, jugadores y tutores.
- Objetivos: reducir horas de cierre, cobros sin identificar, duplicación de registros, choques de agenda y gastos sin respaldo; mejorar autoservicio.

### Principios
- Multiinstitución desde el inicio; cada club posee sus datos/configuración, usuarios, sedes, branding y módulos.
- Una persona puede ser socio, deportista, tutor, entrenador o empleado simultáneamente, sin duplicar ficha dentro del club.
- Web responsive primero, móvil como herramienta diaria; PWA cuando esté justificado. No app nativa inicial.
- Parametrizable, sin código específico por club. ARS y America/Argentina/Buenos_Aires por defecto, formato es-AR.
- No reemplazar al contador, federación, médico, procesador de pagos ni sistema fiscal. Integrar/exportar cuando corresponda.

## 2. Alcance y orden de entrega

| Fase | Alcance | Resultado demostrable |
|---|---|---|
| P0 base | Tenants, autenticación, permisos, auditoría inicial, padrón, familias, disciplinas, inscripciones, cuotas, cobranza manual, cuenta corriente, portal y portería | Familia se inscribe, paga parcial/total y consulta saldo en cuenta independiente |
| P1 diferencial | Caja y cuentas, cierre, presupuestos, subcomisiones, solicitudes, aprobaciones, compromisos, egresos, rendiciones y aportes | Compra/viaje con presupuesto real y trazabilidad de todo el ciclo |
| P2 deportiva y operativa | Temporadas, planteles, asistencia, partidos, agenda, reservas, documentos, comunicación, informes | Entrenador y administrador coordinan semana, familias consultan agenda y reservan sin duplicar turnos |
| P3 comercial | Onboarding, módulos por plan, cobros online, conciliación, soporte, backups probados, observabilidad y despliegue | Piloto autorizado con datos reales y operación estable |
| Evolución | Fichajes avanzados, scouting, estadísticas sofisticadas, torneos completos, cantina, POS/stock, sponsors, ticketing, integraciones físicas/fiscales, apps nativas | Sólo tras validar necesidad y permisos |

P0 y P1 son prioritarios, no el alcance total del producto. Un piloto con pagos manuales puede comenzar antes de P3 si el club lo acepta y supera controles de privacidad, seguridad, backup y operación. Mercado Pago podrá ser requisito comercial según el piloto. No implementar ticketing masivo ni un ERP contable completo en el MVP.

## 3. Roles, permisos y segmentación de acceso

Las autorizaciones se evalúan siempre del lado servidor por acción, club y alcance (sede/actividad/categoría/persona). Ocultar botones no es seguridad. Un usuario puede integrar varios clubes y tener distintos permisos en cada uno. Definir permisos granulares (por ejemplo members.read, charges.generate, payments.record, budgets.approve, gate.check), asignarlos a roles y usar reglas de alcance adicionales.

| Rol | Puede operar | Restricciones clave |
|---|---|---|
| Operador SaaS | Alta/suspensión de tenants, módulos, suscripciones, soporte autorizado | No consulta datos personales por defecto; acceso excepcional temporal, con motivo y auditoría |
| Administrador club | Configuración, sedes, roles, permisos, usuarios, informes | No hereda aprobación ilimitada; separación de funciones configurable |
| Secretaría | Padrón, documentación, familias, inscripciones, becas autorizadas | No registra pagos/ajustes si no tiene permiso financiero |
| Tesorería | Cargos, cobros, imputaciones, caja, conciliación, recibos, cierres, pagos y rendiciones | Cambios financieros por reversión, no borrado; límites y aprobaciones aplicables |
| Comisión directiva | Aprobar/observar/rechazar solicitudes, ver consolidado y respaldos autorizados | No modifica el historial de gastos ya registrados |
| Subcomisión | Solicitar gastos, ver presupuesto y rendir su disciplina | Sin acceso a otras disciplinas o a toda la caja salvo permiso explícito |
| Director/coordinador deportivo | Categorías, planteles, entrenadores, calendario, resultados | Documentación sensible sólo cuando tenga autorización |
| DT/entrenador/profesor | Planteles asignados, asistencia, convocatorias, evaluaciones autorizadas | Sólo sus grupos; no ve deuda familiar ni información médica detallada |
| Portería | Buscar/validar credencial, estado habilitado o no y motivo operacional, registrar acceso | No mostrar montos de deuda, DNI completo innecesario ni documentos sensibles |
| Socio/deportista adulto | Datos propios, cuotas, carnet, actividades y reservas | Sólo sus registros habilitados |
| Tutor | Gestionar personas a cargo autorizadas, cuotas, trámites, agenda y reservas según club | Relación verificada y revocable; nunca otros menores o familias |
| Auditor/contador | Lectura/exportación del alcance autorizado | Sin edición; descargas registradas y limitadas |

El usuario administrador inicial es invitado por el sistema, nunca creado con contraseña compartida. Invitaciones con expiración y revocación. Para acciones críticas, confirmar operación y aplicar reglas de segregación (por ejemplo prohibir autoaprobación configurable). MFA para usuarios privilegiados antes de producción si el proveedor lo permite.

## 4. Módulos y reglas funcionales

### 4.1 Configuración institucional y onboarding
- Crear tenant, nombre, logo, colores, slug, sedes, datos de contacto, zona horaria, moneda, calendario de feriados y política de acceso.
- Configurar deportes, categorías de socio, temporadas, períodos de cobro, tarifas, responsables, cajas y permisos; wizard con pasos retomables.
- Invitar usuarios y asociarlos a roles/alcances. Selector de institución únicamente entre las autorizadas.
- Activar módulos y límites por plan; validar en backend también. Los planes comerciales y precios no están definidos; no inventarlos.
- Importar padrón inicial en CSV/XLSX usando plantilla; mapeo de columnas, vista previa, validación, duplicados, errores por fila, resumen y confirmación. Reimportación segura e idempotente. Registrar origen/lote. Ninguna importación debe pisar datos sin avisar.

### 4.2 Socios, personas, familias y legajos
- Registro único de persona dentro del tenant: identificador interno, tipo/número de documento cuando sea necesario, nombre, fecha nacimiento, contacto, dirección opcional, foto opcional, estado, notas restringidas.
- Membresía con número de socio, categoría, fecha alta/baja, estado (pendiente, activo, suspendido, baja), tarifa y motivo. No exigir membresía a deportistas de una academia si el club lo permite.
- Grupo familiar y relación tutor/dependiente con vigencia y permiso operativo. Una persona no equivale a una cuenta de usuario; adultos responsables pueden tener login sin ser socios.
- Búsqueda, filtros por disciplina/categoría/estado, ficha 360° con pestañas: general, familia, inscripciones, cuenta, documentación, historial, credenciales y asistencia.
- Alta manual o solicitud web pública con revisión. Detectar duplicados antes de crear. Baja conserva historial y cancela futuras generaciones según fechas/reglas. Reactivación autorizada.
- Legajos: categoría documental, fecha de emisión/vencimiento, estado pendiente/vigente/vencido/rechazado, revisión, archivo privado. Recolectar sólo datos necesarios. Aptos médicos: preferir estado de aptitud y vencimiento; restringir archivos y detalle. Alertas configurables.
- Becas/descuentos por persona/familia/actividad con vigencia, tipo fijo o porcentual, autorización e historial. Reglas de compatibilidad y prioridad explícitas.

### 4.3 Deportes y fútbol
El modelo es multideporte: disciplina → temporada → categoría → grupo/plantel. Las categorías pueden ser por edad, año de nacimiento, género o nivel, con reglas configurables y excepción autorizada.

**P0:** catálogo de disciplinas, categorías, tarifas, inscritos, cupo, fechas de alta/baja, responsable y horarios básicos. Estado inscripción: solicitada, activa, lista de espera, suspendida, finalizada/cancelada. Verificar cupo y elegibilidad en servidor.

**P2 fútbol:**
- Planteles de Primera, reserva, inferiores, fútbol femenino, escuelita, futsal u otros configurados por club, no hardcodeados.
- Ficha deportiva separada de ficha administrativa: posición principal/secundaria, dorsal por temporada, pierna hábil opcional, categoría, trayectoria interna y estado de disponibilidad; no obligar estadísticas no pertinentes.
- Cuerpo técnico: DT, ayudante, preparador físico, coordinador y otros roles configurables; asignación con vigencia.
- Entrenamientos: sesión, fecha/hora, espacio, objetivo opcional, convocados, asistencia (presente, ausente, justificado, pendiente); historial y porcentaje con denominador claro.
- Partidos: rival, competición o amistoso, jornada, fecha, lugar, local/visitante, estado, resultado, convocados, titular/suplente, minutos y eventos (gol, tarjeta, sustitución) opcionales. Edición posterior auditada. Resultados y tabla de estadísticas internas; no afirmar resultados oficiales sin fuente.
- Calendario con entrenamientos, partidos, eventos, viajes y usos de espacios. Alertas por cambio.
- Estado operativo de habilitación para convocatoria/partido: inscripción, documentación requerida, vigencia de aptitud/deportiva, sanción registrada y otras reglas configuradas. Diferenciar "requiere revisión" de "no habilitado". Deuda no bloquea necesariamente participación; depende de política autorizada. No decidir aptitud médica ni reemplazar validaciones de AFA/liga.
- Evaluaciones técnicas/seguimiento: formularios simples por categoría, acceso limitado, observaciones y objetivos; historia del jugador. No ranking público automático de menores.
- Exportación de planteles y listados para trámites de liga; integración federativa sólo con API y autorización verificadas.
- En evolución: scouting, pruebas de jugadores, préstamos/transferencias, contratos, estadísticas avanzadas, analítica, preparación física. No almacenar información médica extensa por defecto.

### 4.4 Cuotas, cargos y cuenta corriente
- Conceptos: cuota social, cuota deportiva por inscripción, matrícula, seguro, viaje, uniforme, alquiler, bono/evento, ajustes y otros del club.
- Tarifas versionadas por categoría, disciplina, temporada, sede o regla; moneda, vigencia, vencimiento; descuento calculado con política reproducible. Guardar snapshot de importe/regla aplicada al cargo histórico.
- Generación masiva mensual/por período con vista previa: cantidad, total, beneficiarios, exclusiones, advertencias. Clave de negocio única para cargo recurrente (tenant, persona/membresía o inscripción, concepto, período); reejecutar no duplica. Permitir conceptos extraordinarios con ID de origen.
- Cuenta corriente por persona y grupo familiar con desglose por miembro y concepto; fechas de vencimiento, pagado, saldo, deuda vencida vs no vencida, crédito disponible. La deuda de un grupo se agrega sin duplicar cargos. No inferir que dos tutores comparten responsabilidad si no se configuró.
- Estados calculados: pendiente, parcial, pagado, vencido (condición temporal), anulado/ajustado. No editar monto histórico por cambiar tarifa.
- Pagos manuales: efectivo, transferencia, depósito, otro; fecha, medio, importe, caja/cuenta, referencia y comprobante opcional/política. Transferencia informada por tutor entra a revisión, no se acredita sólo por subir captura.
- Un pago puede imputarse a múltiples cargos; un cargo puede recibir múltiples pagos. Registrar crédito no aplicado, conciliación, devolución, reversión y recibo interno numerado por club/serie. No sobreimputar. Política de asignación manual o sugerida a más antiguo, siempre visible.
- Bandeja de cobros no identificados, conciliación manual de extracto/importación, autorización para ajustes y comprobantes. No duplicar ingresos cuando se identifica un pago ya recibido.
- Recordatorios de vencimiento y mora configurables; no desarrollar spam ni exponer deudas a otros usuarios.
- Recibos internos descargables e imprimibles: folio, club, fecha, pagador, medios, cargos imputados, importes. No presentarlos como comprobantes fiscales válidos si no existe integración correspondiente.

### 4.5 Tesorería y cajas
- Cuentas operativas separadas: efectivo, banco, billetera virtual; estado abierto/cerrado, saldo inicial, movimientos fechados, referencia, responsable y comprobantes.
- Ingresos vinculados a cobros reales, aportes y otros conceptos; egresos vinculados a solicitud/proveedor/evento. Transferencia interna = dos movimientos relacionados, sin incrementar ingreso/egreso consolidado.
- Registrar importes brutos, comisiones, retenciones y netos cuando aplique; distinguir acreditado de disponible. No confundir deuda a cobrar con dinero recibido.
- Movimientos inmutables: correcciones con reversión/contrapartida y motivo, control de acceso y fecha. No permitir editar saldo materializado libremente.
- Conciliación y cierres: saldo esperado vs observado, diferencia, responsable, observaciones, exportación. Cierre aprobado bloquea período según configuración; reapertura excepcional auditada.
- Reportes por período, cuenta, disciplina, categoría, concepto, evento y sede; flujo de caja, cuentas por cobrar y gastos; exportar CSV/XLSX. Contabilidad operativa, no sistema fiscal oficial.

### 4.6 Subcomisiones, presupuesto y rendiciones (diferencial)
- Cada disciplina/subcomisión tiene responsable(s), presupuesto aprobado por ejercicio/período, partidas, fuentes, ajustes autorizados y gastos. El presupuesto no es el saldo de caja.
- Un gasto puede asociarse a evento/viaje/compra/reparación, disciplina, categoría, partida y proveedor; importe, motivo, fecha estimada, cotización y adjuntos. Flujo: borrador → solicitado → observado (devuelto) / rechazado / aprobado → parcialmente pagado / pagado → rendido. Cancelación del remanente no pagado con motivo y permiso. Mantener historial de transiciones.
- Aprobaciones por umbrales y roles, configurables; múltiples etapas cuando el club lo requiera; prohibir autoaprobación si corresponde. Mostrar presupuesto disponible, compromisos abiertos y liquidez proyectada. Si falta presupuesto, impedir o requerir una ampliación autorizada, nunca permitir saldo negativo silencioso.
- Aprobar **reserva presupuesto**, no baja caja. Pago efectivo reduce caja y compromiso pendiente; un parcial reduce sólo el importe pagado. Cerrar rendición no genera otro movimiento. Una cancelación libera sólo el compromiso pendiente. Ajuste/reversión por movimientos auditados.
- Rendición: expediente con solicitud, aprobación(es), pagos, comprobantes y observaciones; validar suma, faltantes y estado. Descargar informe para comisión. Permitir devolución a revisión sin borrar historial.
- Proveedores básicos, cotizaciones y cuenta por pagar; anticipos y compras complejas después de validar proceso.
- Aportes afectados por evento: generar cargos explícitos para participantes/familias con autorización y regla. Al acreditarse, reducen deuda y generan ingreso atribuible al evento; **no amplían automáticamente el presupuesto autorizado**. Ver costo del evento, aportes previstos, cobrados y financiación restante.
- Gastos compartidos entre disciplinas: futuro, desglose de asignaciones que suman el total sin duplicarlo.

Fórmulas (en centavos enteros):
- Disponible presupuesto = autorizado + ajustes aprobados − ejecutado neto − compromiso pendiente.
- Compromiso pendiente = aprobado vigente − monto ejecutado − monto liberado, considerando reversión documentada.
- Saldo de caja = saldo inicial + ingresos netos acreditados − egresos netos + transferencias entrantes − salientes.
- Saldo cargo = importe neto del cargo − imputaciones netas válidas.
- Aportes acreditados de evento no modifican presupuesto salvo ajuste independiente y aprobado.

### 4.7 Instalaciones, agenda y reservas
- Sedes, canchas, gimnasio, salas, quincho y recursos configurables; capacidad, horario, tarifas y reglas.
- Calendario día/semana/mes con filtros por espacio, sede, deporte; misma agenda para entrenamiento, partido, reserva, evento y mantenimiento. Uso interno bloquea espacio igual que alquiler.
- Crear, confirmar, cancelar, reprogramar y marcar ausencia según permisos. Estados: pendiente, confirmada, cancelada, completada, no-show; caducidad explícita de pendiente si hay seña. Guardar razón de cancelación.
- Impedir concurrencia de reservas superpuestas con regla transaccional de DB (intervalos semiabiertos [inicio, fin), capacidad unitaria por cancha; para clases con capacidad N usar contador y bloqueo transaccional). No basta revisar desde UI.
- Reserva por socio o externo autorizado, concepto de cobro, seña, saldo y política de cancelación/reembolso. No duplicar pago. Si llega pago tras expiración, enviarlo a resolución/reembolso, no recuperar turno ya vendido.
- Agenda recurrente con ocurrencias y excepciones; conservar historial; horarios locales mostrados correctamente.
- Portal familiar: disponibilidad, filtro básico, confirmar, cancelar y recibir comprobante. Más adelante link público de alquiler, precios dinámicos, ocupación y lista de espera.

### 4.8 Portería y credenciales
- Carnet digital por socio/deportista; identificador QR opaco, revocable y sin PII incrustada. Búsqueda manual alternativa; tratamiento si QR robado o expirado.
- Motor de política configurable: membresía vigente, inscripción activa si requiere, documentación válida, deuda según umbral/período de gracia, excepciones autorizadas y vigentes.
- Resultado: habilitado / no habilitado / requiere revisión, con motivo operativo y timestamp. Acceso manual excepcional sólo con permiso y motivo; log de resultado y actor/sede.
- Vista móvil de alto contraste, botones grandes, cámara cuando el navegador lo permita. Inicialmente requiere conexión; no simular validación offline fiable. Fase posterior: credenciales temporales/rotativas, control offline y hardware con protocolo aprobado.
- Política de acceso explícita y separada de elegibilidad deportiva; deuda nunca se muestra en importes a portería.

### 4.9 Portal socio/familia
- Inicio móvil: saldo total y vencimientos, carnet, próximos entrenamientos/partidos, reservas y avisos.
- Selector de perfil propio y personas a cargo autorizadas, cuenta con desglose, pagos y recibos, informar transferencia, pagar online sólo si integración real habilitada.
- Inscripciones/renovación, solicitud de alta/baja, datos de contacto, documentación solicitada, reservas, consulta y seguimiento de reclamos.
- Notificaciones internas con leído/no leído, preferencias; nunca publicar datos privados en avisos generales.
- Usuario ve únicamente su grupo autorizado. UI no puede habilitar otra familia cambiando un ID.

### 4.10 Comunicaciones, documentos, gobierno e informes
- Avisos segmentados por club/sede/disciplina/categoría/grupo, fecha y autor, vista previa, estado y registro de envío. P0/P2: bandeja interna; email mediante adaptador después. WhatsApp oficial y push sólo con consentimiento/preferencias, credenciales y política vigente.
- Carpeta institucional (P2): actas, estatuto, balances, subsidios, rendiciones, vigencias, responsable, acceso y versión; exportación para traspaso de autoridades. No asumir mismas obligaciones legales en todas las jurisdicciones ni emitir certificaciones automáticamente.
- Informes: socios activos/altas/bajas; cobranzas emitidas vs recaudadas; saldo y mora por períodos; deuda por disciplina; ingresos/egresos; disponibilidad presupuestaria; gastos por estado; rendiciones pendientes; asistencia por categoría; ocupación de canchas; accesos agregados. Cada KPI indica período/filtros y fuente; drill-down coherente.
- Exportaciones con filtros, permisos, encoding UTF-8 y columnas documentadas; evitar fórmulas ejecutables al abrir CSV/XLSX. Archivos sensibles privados, caducidad y auditoría.
- Dashboard permite elegir sede/período y sólo muestra métricas autorizadas, con accesos operativos a bandejas pendientes y tareas.

### 4.11 Extensiones comerciales (backlog, no prometer en piloto)
- Cantina: POS básico, productos, stock, ventas y caja por sector.
- Tienda: indumentaria, pedidos, stock, cobro y retiro.
- Sponsors/convenios: acuerdos, vencimientos, contraprestaciones, beneficios.
- Eventos y entradas: cupos, tipos de socio, elegibilidad, inscripciones/pagos; ticketing masivo sólo con evaluación de dimensionamiento.
- Web pública institucional, noticias, calendario, captación e inscripciones.
- Personal y honorarios, inventario, mantenimiento, activos, incidentes y soporte.
- Integraciones con ligas/federaciones, contabilidad, facturación ARCA, hardware, bancos y canales oficiales. No depender de scraping, APIs no autorizadas ni credenciales compartidas.

## 5. Recorridos principales (casos de producto)

### A. Familia Acosta: inscripción, deuda y acceso
1. Secretaría registra a tutor y dos menores (Mateo fútbol Sub-13; Lucía vóley Sub-15), vincula responsables con permisos y confirma inscripciones.
2. Cargos del mes: cuota social familiar ARS 12.000 + fútbol 9.000 + vóley 11.000 − descuento hermanos 3.200 = **28.800**.
3. Tutor entra con su propia cuenta y ve conceptos y vencimientos. Tesorería registra pago parcial ARS 10.000; deuda baja a 18.800 y caja sube 10.000. Otro pago por 18.800 deja saldo cero.
4. Portería consulta QR: según política demo, antes del pago total figura pendiente y después habilitado; sólo motivo operativo.
5. Recarga de página y otra sesión tienen el mismo estado. Repetir generación del mes o request de pago no duplica. Revocar tutor impide acceso a perfiles correspondientes.
6. Recibo descargable no fiscal; historial permite revisar imputaciones.

### B. Viaje de vóley: presupuesto, aportes y rendición
Caja inicial 350.000 y presupuesto autorizado 400.000. Este ejemplo aísla el gasto (no suma los cobros del caso A).
| Acción | Caja | Disponible presupuesto | Compromiso pendiente | Ejecutado |
|---|---:|---:|---:|---:|
| Inicial | 350.000 | 400.000 | 0 | 0 |
| Solicitud 280.000 | 350.000 | 400.000 | 0 | 0 |
| Aprobación | 350.000 | 120.000 | 280.000 | 0 |
| Pago parcial 100.000 | 250.000 | 120.000 | 180.000 | 100.000 |
| Pago final 180.000 | 70.000 | 120.000 | 0 | 280.000 |
| Aporte familiar 15.000 acreditado | 85.000 | 120.000 | 0 | 280.000 |
| Rendición cerrada | 85.000 | 120.000 | 0 | 280.000 |

Costo por cubrir con otras fuentes: 265.000 tras ese aporte. Antes de pago, cancelar gasto aprobado libera 280.000; después de pago parcial, sólo puede liberarse el remanente de 180.000, sujeto a política. Probar intento de doble aprobación y pago concurrente; presupuesto/caja deben seguir consistentes.

### C. Jornada deportiva
Coordinador agenda dos planteles y una cancha. Entrenador registra asistencia, crea partido y convoca. Secretaría verifica requisitos; tutor recibe horario actualizado. Una reserva para el mismo espacio y tiempo falla con explicación y alternativas. Partido finalizado muestra resultado y estadísticas internas.

### D. Acreditación externa
Tutor informa transferencia a nombre de otra persona. Tesorería identifica contra extracto y vincula al grupo sin recrear ingreso. Si posteriormente se activa MP, evento repetido, fuera de orden o fraudulento no duplica pago ni concede acceso indebidamente.

## 6. Mapa de navegación y experiencia visual

**Backoffice (desktop sidebar + navegación adaptable móvil)**
Inicio · Socios · Familias · Inscripciones · Deportes · Planteles · Agenda · Instalaciones · Reservas · Cuotas · Cobranzas · Tesorería · Presupuestos · Solicitudes y aprobaciones · Rendiciones · Portería · Comunicación · Documentos · Reportes · Configuración.

Rutas propuestas: /app/[club]/dashboard, /members, /members/[id], /families, /sports, /teams/[id], /calendar, /bookings, /charges, /payments, /cash, /budgets, /expenses/[id], /approvals, /gate, /documents, /reports, /settings (todas bajo prefijo de club y autorización). Portal separado /portal/[club]/...; administración SaaS separada /platform/...; login, invitación y alta pública con alcance limitado. El slug es navegación, no autorización.

**Criterios UX:**
- Producto original, sobrio y moderno, no clon de ninguna herramienta. Base neutra clara, marca del club como acento configurable con contraste; iconos consistentes; modo oscuro opcional más adelante.
- Jerarquía con header (club/sede, búsqueda contextual, perfil), breadcrumbs útiles, tabla con búsqueda/filtros, paginación servidor, orden y acciones por fila; formularios con validación de campo/servidor.
- Evitar decorar con texto innecesario, cards redundantes, dashboards llenos de gráficos ficticios y animaciones distractoras. Usar estados vacíos accionables, skeletons, errores recuperables, confirmaciones financieras y notificación de resultado.
- Accesibilidad de teclado, foco, etiquetas, contraste, no depender sólo del color, mensajes de error relacionados al campo. Validar a 360 px, tablet y escritorio. Portal y portería mobile-first.
- No usar fotos de menores reales, nombres de clubes reales ni assets protegidos para seed. Club Horizonte y Club del Parque son ficticios. Logo simple original o inicial configurada.

## 7. Modelo de datos lógico (propuesta inicial)

Usar PostgreSQL, IDs UUID, created_at/updated_at UTC, actor en operaciones importantes. Toda entidad de negocio pertenece a tenant_id. Foreign keys compuestas con tenant_id cuando corresponda para impedir referencias cruzadas. Índices por tenant + filtros frecuentes; restricciones únicas por alcance. Tablas globales (identidad/plataforma) excepcionales y protegidas. No guardar datos sensibles en logs.

| Dominio | Entidades sugeridas y relación clave |
|---|---|
| SaaS | tenants, tenant_settings, branches, feature_entitlements, subscriptions, users/profiles, tenant_memberships, roles, permissions, role_permissions, membership_roles, scoped_assignments, invitations |
| Personas | people, memberships, membership_types, families, family_members, guardian_relationships, person_user_links, document_types, person_documents, credential_tokens, status_history |
| Deportes | sports, seasons, categories, teams, team_staff, enrollments, team_members, sessions, attendance_records, fixtures, lineups, match_events, eligibility_rules, evaluations |
| Cobranza | fee_concepts, fee_plans, fee_plan_versions, discount_rules, discount_assignments, billing_runs, charges, charge_adjustments, payments, payment_allocations, payment_reversals, receipts, payment_notices, reconciliation_items, provider_events |
| Tesorería | cash_accounts, cash_movements, cash_transfers, reconciliation_sessions, cash_closings, financial_categories, suppliers |
| Subcomisión | committees, committee_members, budget_periods, budgets, budget_lines, budget_adjustments, expense_requests, approval_steps, approvals, commitments, expense_payments, expense_documents, settlements, settlement_items, event_contributions |
| Espacios | facilities, facility_resources, availability_rules, calendar_events, bookings, booking_occurrences, booking_holds, maintenance_blocks |
| Operación | access_policies, access_events, access_exceptions, announcements, notification_deliveries, institutional_documents, support_requests, attachments, audit_events, import_batches, import_rows, export_jobs, idempotency_keys |

Diagrama conceptual:
- tenant 1:N sedes, miembros, personas, deportes, cuentas de caja.
- Persona 1:N membresías históricas e inscripciones; N:M familia a través de sus miembros; relaciones de tutoría independientes, revocables.
- Deporte 1:N categorías/planteles; categoría/temporada 1:N inscripciones; plantel 1:N sesiones y partidos; asistencia N:M sesión/persona.
- Cargo N:M pago mediante imputación con amount_minor; pago 1:N recibos/ajustes según política; ingreso vinculado a origen único.
- Presupuesto 1:N partidas y solicitudes; solicitud 1:N aprobaciones, compromisos, pagos y documentos; rendición agrupa pagos de esa solicitud; aporte vincula evento y cargo.
- Reserva/actividad compiten por recursos de calendario. Usar una fuente común de ocupación, no dos agendas independientes.

Diseñar ERD con cardinalidades y DDL real en docs antes de P0. Estados y montos derivados no deben divergir: si se almacenan snapshots, actualizarlos en la misma transacción y probar reconciliación. Prohibir floats para dinero; usar bigint minor units y serializar seguros (string decimal si corresponde). No calcular montos de negocio en cliente. Fechas de calendario local y períodos diferenciados de instantes UTC. Preferir consultas agregadas bien indexadas; no introducir caché financiera hasta demostrar necesidad.

## 8. Arquitectura técnica recomendada

**Si empieza de cero:** monolito modular TypeScript, Next.js (App Router) + React + PostgreSQL + Supabase para Auth/DB/Storage privado como opción administrada; Tailwind y componentes accesibles propios o de librerías abiertas. Usar versiones estables compatibles verificadas al instalar y fijar lockfile. Next.js sirve UI y backend con Route Handlers/Server Actions detrás de servicios de dominio. No combinar sin motivo con FastAPI, Firebase, microservicios o varias DB. Si ya hay stack viable, preservar y justificar adaptación. Alternativa si requiere hosting propio: Postgres + backend Node/FastAPI y frontend React, únicamente tras decisión de costos/infra.

### Organización sugerida
```
src/
  app/                 páginas, rutas y handlers
  components/          UI compartida
  modules/
    identity/ tenants/ people/ sports/ billing/
    treasury/ budgets/ bookings/ access/ communications/
    reports/ platform/
  lib/                 auth, db, RBAC, validation, logger
  server/              servicios, repositorios y transacciones
supabase/
  migrations/
  seed.sql
tests/                 unit, integration, e2e, fixtures
docs/
.env.example
CLAUDE.md
README.md
```

- Validación de entradas con esquemas (p. ej. Zod), tipos generados desde DB cuando convenga; errores de dominio estables, API consistente, paginación. No confiar en frontend, headers de tenant ni IDs enviados por usuario.
- Auth con invitación, recuperación y sesiones verificadas; asociación auth ID a perfil y pertenencias activas. Cliente utiliza token de usuario; RLS de PostgreSQL complementa permisos del servidor. Minimizar uso de service role; aislarla en backend exclusivamente para jobs/admin autorizados y validar tenant explícito. No exponer claves secretas con prefijo público.
- Para operaciones financieras, múltiples cambios atómicos: RPC/procedimientos SQL auditados o transacción real de servidor. Si se elige Supabase, no simular transacción encadenando requests independientes. Bloqueo de filas y constraints para límites de presupuesto, imputaciones, unicidad y concurrencia.
- Storage privado, URLs firmadas de corta duración tras verificar autorización, prefijos tenant/objeto, límites MIME/tamaño y escaneo de archivos antes de datos reales. Cero bucket público para legajos.
- Jobs de generación de cuotas/notificaciones/conciliación con locks, reintentos, idempotencia, cola o tabla outbox y estado. Evitar trabajos duplicados por escalado.
- API HTTP propuesta (adaptable): GET/POST /api/clubs/{club}/members, /families, /enrollments, /charges; POST /billing-runs/preview, /billing-runs/commit, /payments, /payments/{id}/allocate, /payments/{id}/reverse, /expenses/{id}/submit|approve|reject|pay|settle, /bookings, /bookings/{id}/cancel, /gate/check. GET /reports/{type}. API externa sólo cuando haga falta. Contrato de errores con status correcto, detalles no sensibles y correlation_id.
- Tests: Vitest o equivalente (reglas puras), integración contra Postgres local real y Playwright para recorridos. CI con lint/typecheck/test/build, migraciones y test de aislamiento. Tests de concurrencia reales con dos conexiones/peticiones.
- Entorno local documentado (Node LTS compatible, gestor de paquetes único, Supabase CLI/Docker si se elige); un comando para migrar/seed y otro para app. No almacenar .env, tokens, backups ni datos reales en Git. Separar dev/staging/prod. Verificar la documentación oficial antes de instalar versiones concretas.
- Hosting: frontend/backend y DB/archivos administrados o autohospedados con costo estimado y plan de operación. No asumir que hosting compartido PHP soporta Next.js o Postgres; evaluar requisitos, exportabilidad y backups antes de contratar.

### Integraciones externas
- Adaptadores explícitos para pagos, email y mensajería; implementación mock únicamente en modo demo/test con etiqueta visible.
- Mercado Pago: cada club debe operar con su propia cuenta y autorización (evaluar OAuth/marketplace/documentación aplicable). No almacenar tarjetas ni recibir fondos de socios en cuenta del SaaS. Validar método de integración y condiciones del proveedor; credenciales de sandbox primero. Implementar redirect seguro, verificación oficial de notificación según producto, consulta server-to-server, tenant derivado de cuenta configurada, cotejar monto/moneda/referencia, clave idempotente persistente, eventos únicos y estados fuera de orden. Un retorno del navegador no prueba acreditación. Separar pago, comisión, devolución, retención y contracargo. Si falla, registrar para conciliación. Usar HTTPS y secretos rotables. No activar con credenciales reales sin autorización.
- ARCA: comprobante interno en MVP; integrar emisión fiscal sólo después de relevamiento con contador, régimen aplicable y documentación oficial.
- WhatsApp: API autorizada y plantillas/preferencias, no automatizar cuentas personales ni usar APIs informales.
- Federación/hardware: integrar sólo tras confirmar APIs, contratos, protocolos y permisos; no bloquear MVP.

## 9. Seguridad, privacidad y continuidad

- Amenazas: acceso horizontal entre personas/familias o tenants, abuso de operador privilegiado, inyección, XSS, CSRF, archivos maliciosos, token QR robado, fraude en confirmación de pagos, carreras de reservas/imputaciones, fuga en exportaciones.
- Defensa: autorización por recurso en cada request, RLS deny-by-default, relaciones compuestas, tests negativos, consultas parametrizadas, validación, protección CSRF según mecanismo de sesión, cookie segura, CSP, rate limit en login/QR/pago, sanitización de contenido, gestión de secretos server-side, rotación y TLS.
- Auditoría de login/roles, cambios de padrón, descuentos, cargos, pagos, aprobaciones, excepciones, exportaciones, acceso de soporte, cierres y reversión; actor, tenant, tipo acción, ID objeto, timestamp, motivo, cambios mínimos y correlación. Sólo append para usuarios normales; no incluir contraseñas, tokens, DNI completo o documentos en log.
- Datos de menores y salud: minimización, autorización de tutor verificada, acceso por necesidad, compartición y exportación restringidas, revisión de retención y baja según jurisdicción/contrato. Datos de prueba siempre ficticios. No dar por cumplida normativa sin revisión profesional.
- Backups cifrados de DB y storage, política de retención, restauración periódica probada en entorno aislado. Objetivos iniciales propuestos a validar: RPO 24 h, RTO 8 h (según plan/criticidad); no prometer SLA todavía.
- Monitoreo de errores/latencia, healthcheck, logs estructurados sin PII, alertas por fallos de jobs/pagos. Procedimiento de incidentes y revocación de acceso. Plan de exportación/salida de datos del club y separación de suscripción SaaS respecto de cobros a socios.
- Revisión antes del piloto: permisos, aislamiento, manejo de menores, backups/restauración, políticas de acceso y privacidad, consentimiento/documentos cuando aplique, credenciales reales y contrato del club; validar requisitos legales vigentes con asesoría.

## 10. Datos de prueba y criterios de aceptación mínimos

Seed determinista: Club Horizonte (fútbol y vóley; familia Acosta, dos espacios, presupuesto viaje), Club del Parque independiente, roles y usuarios de prueba local sin secretos reales, socios con estados diversos y fechas/moneda reproducibles. No incluir credenciales demo en producción. Reiniciar seed sólo en entorno de desarrollo explícito.

| ID | Prueba | Resultado esperado |
|---|---|---|
| T01 | Login y usuario de Club A intenta acceder a ID/slug/exportación/archivo de B | 403/404 según política; ninguna información de B |
| T02 | Tutor intenta abrir otro menor o relación revocada | Denegación real en API/DB |
| T03 | Secretaría importa existentes, nuevos y filas inválidas | Vista previa y resumen exactos; no duplicados ni actualización accidental |
| T04 | Familia Acosta con hermanos y descuento | Total 28.800, desglose y regla reproducibles |
| T05 | Reejecutar generación mensual | Mismos cargos; 0 duplicados |
| T06 | Pago parcial 10.000 + pago final 18.800 | Saldo 18.800 y luego 0; caja +28.800 una sola vez |
| T07 | Intentar sobreimputación, repetir pago, reversión | Rechazo/idempotencia y contrapartida exacta |
| T08 | Portería antes y después de pago | Resultado según política; sin montos; log y excepción autorizada |
| T09 | Consultar cuenta desde otra sesión/recargar | Persistencia central y misma verdad financiera |
| T10 | Aprobar gasto 280.000 de 400.000 | Disponible 120.000; caja intacta |
| T11 | Pagar parcialmente, completo y rendir | Casos de tabla B; sin movimiento extra al rendir |
| T12 | Dos aprobaciones concurrentes que exceden presupuesto | Sólo se aprueban importes permitidos |
| T13 | Cancelar compromiso pendiente | Libera remanente; no borra lo pagado |
| T14 | Aporte 15.000 acreditado | Caja +15.000, deuda -15.000 y presupuesto sin cambio |
| T15 | Reserva concurrente al mismo espacio | Una confirmada, otra conflicto; entrenamiento también bloquea |
| T16 | Entrenador intenta editar otra categoría | Denegado; puede registrar asistencia de la suya |
| T17 | Comprobante privado y link firmado expirado | Denegado fuera de alcance o vencimiento |
| T18 | Notificación de proveedor duplicada/inválida/desordenada (fase integración) | Sin doble ingreso ni concesión indebida, webhook verificado |
| T19 | CSV exportado y cierre de caja | Totales coinciden con movimientos, filtros y permisos; sin fórmulas inyectables |
| T20 | Restaurar backup de staging y revisar integridad | Datos y archivos recuperables; informe de tiempos reales |
| T21 | Ver UI en 360 px y escritorio, teclado, errores de red | Flujo principal legible y recuperable; protección contra doble submit |

Además probar montos cero/negativos no permitidos, descuentos mayores al cargo, período de fin de mes, baja/pausa a mitad de período, duplicación de familia, cancelación de reserva, fecha límite, invalidación de sesiones y permisos. Tests con datos de dos instituciones para cada dominio, no sólo login.

## 11. Backlog de implementación y Definition of Done

| Entrega | Tareas principales | Condición de salida |
|---|---|---|
| E0 | Auditoría, ADR, repo, tooling, CI, arquitectura, modelos iniciales | Entorno reproducible y documentación |
| E1 | Auth, roles, tenants, configuración, invitaciones, seed | T01/T02 y test roles |
| E2 | Padrón, familia, alta/inscripciones, importador, portal básico | T03/T04 |
| E3 | Tarifas, generación, cargos, pagos, imputaciones, recibos, acceso | T05–T09 |
| E4 | Cajas, movimientos, reportes operativos, cierres, conciliación manual | T19 y coherencia financiera |
| E5 | Presupuestos, solicitudes, aprobaciones, compromisos, pagos y rendición | T10–T14 |
| E6 | Deportes, fútbol, planteles, asistencia y partidos | T16 y caso jornada |
| E7 | Agenda, recursos, reserva/cancelación, portal y comunicaciones | T15, T21 |
| E8 | Documentación, informes, hardening, backups, observabilidad, onboarding | T17/T20/T21 |
| E9 | Mercado Pago sandbox, conciliación/reintentos, staging y piloto autorizado | T18 y checklist antes de producción |

Priorizar P0 completo antes de E5. E6/E7 pueden cambiar de orden según cliente. Pedir a Claude estimar cada entrega en rango (horas/días efectivos) tras auditar repo y dependencias, no confundir generación de código con operación lista para vender.

Definition of Done: flujo real persistente; server-side authorization; transacciones/validaciones y auditoría; UI funcional responsive con estados vacíos/error/carga; migración reproducible; datos ficticios; pruebas positivas, negativas y concurrencia cuando aplique; lint/typecheck/build comprobados; documentación y estado actualizados. Sin secretos, botones muertos ni afirmaciones falsas. Informar explícitamente cuando una prueba no se pudo correr.

## 12. Estrategia de producto, comercialización y piloto

- Modelo SaaS recurrente por institución; precios/planes a validar por socios activos, módulos, sedes y soporte. Posible setup/migración pago y módulos premium. No fijar importes sin investigación comercial actual. No cobrar comisión por pagos de socios sin definir contrato, integración y costos; separar abono del software de las cuotas de cada club.
- Modalidad demo de datos ficticios y tenant separado; reinicio seguro; mostrar flujo familiar, acceso y gasto con rendición. Demo HTML histórica útil para explicar casos, no para reutilizar localStorage como persistencia.
- Piloto con una sede, fútbol y otra disciplina; definir padrón, cargos, responsables, reglas, capacitación y soporte. Acuerdo sobre quién administra, qué datos se migran, medidas de seguridad, costos y salida.
- Métricas de validación: minutos invertidos en cierre, número de transferencias no identificadas, solicitudes hasta rendición, porcentaje de gastos con respaldo, tiempo para resolver consulta de socio, reservas autoservicio, choques de agenda, ausencias y horas de soporte. Baseline antes y después con la misma ventana/definición. No prometer reducción porcentual sin evidencia.
- Entrevistas a tres clubes de perfiles diferentes: mostrar último cierre con datos tapados, última inscripción problemática, gasto real y aprobación, cambio de cancha, experiencia del tutor. Preguntar quién autoriza compra, sistema actual, presupuesto y qué resultado justifica continuar pagando. No inducir respuestas.
- Validar diferencial contra demos de competidores: familia con hermanos y beca, pago parcial/tercero, gasto por disciplina desde solicitud hasta rendición, compromiso vs caja, aporte afectado, conflicto de cancha y permiso por grupo. Clasificar como documentado, parcial, no verificado o excluido explícitamente. No interpretar el silencio de un sitio como carencia.

## 13. Referencias y antecedentes

Usar funcionalidad como inspiración, nunca copiar interfaz, textos, logotipos ni activos de competidores. Validar condiciones y capacidades reales en demos o documentación vigente. Los proveedores publican beneficios comerciales, no necesariamente evidencia independiente. No se incluyen precios comparativos porque cambian y requieren investigación específica.

### Competidores
- Clubin — https://clubinarg.com/ y https://clubinarg.com/precios : padrón, cuotas, carnet QR, app, disciplinas, agenda y asistencia. https://clubinarg.com/ayuda-para-socios : recorrido socios.
- Clubbi — https://www.clubbi.io/clubes ; https://www.clubbi.io/funciones/tesoreria-del-club ; https://app.clubbi.io/funciones/conciliacion-de-transferencias ; https://app.clubbi.io/precios : pagos parciales, cuenta, conciliación, cajas, proveedores y compras declaradas.
- Lila Clubes — https://lilaclubes.com/ ; https://mkt.lilaclubes.com/agendar-demo ; https://lilaclubes.com/hardware/ : accesos, gastos, comunicación, credencial, reservas e integración de equipos declarada.
- GestiónClub — https://gestionclub.com.ar/ ; https://gestionclub.com.ar/cobro-de-cuotas-de-socios ; https://gestionclub.com.ar/terminos : socios, deportes/categorías, cuotas, cobranzas, asistencia y portal; revisar reglas concretas de becas/descuentos.
- CuotaQ — https://www.cuotaq.com/ar/clubes-deportivos y CajaClub — https://cajaclub.com.ar/perfil-club.html : referencias previas para contrastar subcomisiones, cuotas y finanzas; alcance específico pendiente de reconfirmar.

Se revisaron el 27/12/2026 resultados de páginas comerciales de Clubin, Clubbi, Lila y GestiónClub para actualizar el contexto general; no se hicieron demos autenticadas ni auditorías técnicas. Los enlaces restantes provienen del dossier de noviembre y deben verificarse.

### Investigación/contexto argentino (del dossier original; revalidar vigencia y jurisdicción)
- RENACED: https://www.argentina.gob.ar/sites/default/files/2023/08/informe_renaced_-_digital.pdf (campo 2021; contexto estructural, no estimación actual de mercado).
- Registro nacional de clubes: https://www.argentina.gob.ar/jefatura/deportes/registro-nacional-de-clubes-de-barrio-y-de-pueblo-ley-27098
- Guía/manual: https://www.argentina.gob.ar/sites/default/files/manual_clubes_de_barrio_ok.pdf
- Auditoría pública CABA: https://agcba.gob.ar/docs/inf-20251215_2507---Clubes-de-Barrio..pdf (expedientes auditados, no generalizar a todos los clubes).
- DPPJ Buenos Aires: https://www.gba.gob.ar/dppj/asociaciones_civiles
- AAIP derechos de datos personales: https://www.argentina.gob.ar/aaip/datospersonales/derechos
- AFA informe clubes: https://www.afa.com.ar/reglamentos/posts/informe-de-clubes-afa-2025 (segmento profesional, no extrapolar a barriales).
- Documentación de entradas River: https://www.cariverplate.com.ar/venta-de-entradas/como-comprar-entradas (referencia de reglas/elegibilidad futuras, no prioridad del piloto).
- Los antecedentes completos de mercado, fuentes, límites y entrevistas están en el dossier de 28/11/2026. El software no resuelve por sí solo falta de ingresos, costos energéticos ni dificultades de financiamiento.

### Documentación técnica oficial a consultar durante implementación
- Next.js: https://nextjs.org/docs
- Supabase: https://supabase.com/docs ; RLS https://supabase.com/docs/guides/database/postgres/row-level-security
- PostgreSQL: https://www.postgresql.org/docs/current/
- Playwright: https://playwright.dev/docs/intro
- OWASP ASVS: https://owasp.org/www-project-application-security-verification-standard/
- Mercado Pago Developers Argentina: https://www.mercadopago.com.ar/developers/es/docs ; notificaciones para Orders https://www.mercadopago.com.ar/developers/es/docs/checkout-api-orders/notifications ; verificar documentación específica del producto elegido y credenciales de prueba.
- ARCA: https://www.arca.gob.ar/ (consultar documentación aplicable antes de implementar).
Estas referencias son puntos de partida, no fijan versiones ni garantizan que una integración esté habilitada para el club.

### Material previo del autor
- brief-gestion-integral-de-clubes.md (26/11/2026): alcance base.
- club-horizonte.html (26/11/2026): prototipo local con escenarios familia Acosta, dos canchas, viaje; simulado y guardado por navegador.
- dossier-y-brief-clubes.md (28/11/2026): investigación y validación comercial.
Este documento consolida esos antecedentes y suma diseño técnico, fútbol, pruebas y roadmap. No se ha auditado un repositorio de producción, ni probado una integración real.

## 14. Prompt corto de lanzamiento para Claude Code

> Leé este BRIEF MAESTRO completo y aplicalo como fuente de alcance. Sos el responsable de construir un SaaS real y mantenible de gestión integral de clubes argentinos, con fútbol como vertical inicial, sin perder multideporte. Inspeccioná primero el repositorio. Si hay código, preservalo y clasificá flujos como funcionales/parciales/simulados/pendientes. Si está vacío, inicializá una arquitectura modular TypeScript + Next.js + PostgreSQL/Supabase propuesta en el brief, explicando cambios justificados. No uses datos reales ni servicios pagos sin autorización.
>
> Generá el plan de entregas, documentación y base de identidad/tenants, permisos por club y alcance, migraciones, seed de dos clubes y pruebas. Luego implementá P0 por cortes verificables: alta familiar → inscripción → generación de cargos → pago parcial/total → saldo y validación de acceso. No hagas botones simulados ni uses localStorage para guardar datos de negocio. Probá persistencia entre sesiones, aislamiento de tenants, permisos de tutor, duplicados e imputaciones. Continuá con presupuesto → solicitud → aprobación → compromiso → egreso → rendición y luego agenda/deportes según roadmap. No intentes construir todas las fases simultáneamente.
>
> Al terminar este primer ciclo, entregá resumen, estado real, decisiones, archivos, comandos reproducibles, usuarios locales de test, pruebas ejecutadas, resultados y siguiente entrega recomendada. Si no podés verificar algo, decilo. Pedí aprobación sólo para decisiones costosas, irreversibles o que involucren producción/datos reales. El producto debe ser usable, seguro y comercializable; no solamente visualmente atractivo.
