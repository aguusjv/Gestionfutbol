# Operación

Todo lo de acá está probado **sólo en local**, con datos ficticios. No hay ambiente publicado: programar estas tareas en un servidor es parte de E9.

## Copias de seguridad
- `pnpm backup`: guarda en `backups/` (fuera de Git) un archivo cifrado con la base completa, los roles del servidor y los archivos subidos. La base y los totales de control son del mismo instante.
- `pnpm backup:check [archivo]`: abre la copia, la restaura en un servidor Postgres nuevo y aislado, compara y mide. No toca la base de trabajo.
- Cifrado AES-256-GCM con `BACKUP_KEY`. Un archivo alterado, cortado o abierto con otra clave se rechaza. **Sin la clave la copia no se puede abrir**: se guarda en un gestor de contraseñas, nunca junto a las copias.
- Se conservan todas las de 7 días, una por semana durante 5 semanas y una por mes durante 12 meses.
- Objetivos a validar: perder como máximo 24 horas de datos y volver a funcionar en 8 horas.

### Último ensayo, 28/12/2026
| Contenido | Resultado |
|---|---|
| 65.858 filas en 88 tablas y 2 archivos, 3,4 MB | Correcto |
| Copiar y cifrar | 0,9 s |
| Abrir, levantar un servidor, restaurar y comparar | 5,3 s |

El ensayo compara filas por tabla, total de caja y de cuotas, huella de cada archivo, protección por club en todas las tablas, y que con el rol de la aplicación no se vea nada sin sesión.
Los tiempos son de un equipo local con pocos datos: no sirven para prometer un plazo.

### Falta antes de datos reales
1. Repetir el ensayo contra el servicio contratado. En Supabase alojado no hay acceso de superusuario y el procedimiento va a cambiar.
2. Guardar las copias en otro proveedor o cuenta, y programarlas una vez por día.
3. Probar la vuelta completa: apuntar la aplicación a la base restaurada y volver a subir los archivos.

El plan gratuito de Supabase no incluye copias automáticas y el Pro conserva 7 días (consultado el 28/12/2026 en supabase.com/pricing). Su página de precios no dice que incluyan los archivos subidos: por eso esta copia los guarda.

## Procesos de fondo y alertas
`POST /api/jobs` se llama cada pocos minutos. Vence reservas, prepara recordatorios, controla pagos en línea, renueva sus autorizaciones, envía correos y revisa alertas. Si un paso falla, los demás corren igual.

| Alerta | Cuándo se abre | Qué mirar |
|---|---|---|
| Correos que no salieron | Hubo cinco intentos fallidos en 2 días | Proveedor de correo y `last_error` en `app.deliveries` |
| Correos demorados | Más de 30 minutos en espera | Que corra `/api/jobs` y que haya un adaptador configurado |
| Errores del sistema | 5 o más en una hora | Estado del sistema: operación, ruta y código |
| Pagos en línea avisados y sin asentar | Más de una hora | Estado de Mercado Pago, errores `online_failed` y que corra `/api/jobs` |
| Autorización de Mercado Pago por vencer | No se pudo renovar sola | Pedir al club que vuelva a conectar la cuenta |
| Copia atrasada | Más de 26 horas sin una copia correcta | Salida de `pnpm backup` |

Cada alerta se avisa una vez por correo a quien opera la plataforma y se cierra sola. Se ven en **Plataforma › Estado del sistema**.

Si se frena el propio proceso, no puede avisar. Para eso está `GET /api/health/ops`: responde 503 si los procesos o las copias se atrasaron. Hay que consultarlo desde un servicio externo, todavía sin contratar. `GET /api/health` dice sólo si la aplicación llega a la base.

## Accesos
- **Perdió el teléfono:** entra con un código de respaldo y configura otro.
- **Perdió también los códigos:** quien administra el club, después de confirmar que es esa persona, va a Usuarios › Cambiar acceso › Quitar el segundo factor.
- **La cuenta es la única que administra, o entra a más de un club:** `pnpm mfa:reset correo "motivo"`, desde el servidor. Hoy el comando sólo corre en local.
- **Salida de alguien del equipo:** Usuarios › Revocar todo el acceso. Rige en el pedido siguiente.

## Incidente de seguridad
1. **Cortar.** Revocar la cuenta. Si es un club, suspenderlo desde Plataforma. Si es un secreto, rotarlo: `SUPABASE_SECRET_KEY`, contraseña de `app_server`, `JOBS_SECRET`, `PAYMENTS_CLIENT_SECRET` o `PAYMENTS_WEBHOOK_SECRET`. Si se cambia `PAYMENTS_TOKEN_KEY`, cada club tiene que conectar su cuenta de nuevo: esa clave se guarda como la de las copias.
2. **Conservar.** Hacer una copia y guardar los registros antes de corregir. La actividad no se puede modificar ni borrar.
3. **Medir.** Actividad del club: exportaciones, archivos abiertos y cambios de acceso, por persona y hora.
4. **Avisar.** Al club afectado, qué pasó y qué datos alcanzó. Los plazos y avisos legales los define un profesional.
5. **Corregir** con una prueba que falle sin el arreglo, y anotar la causa.
