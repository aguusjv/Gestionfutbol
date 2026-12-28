# Gestión Clubes

Plataforma web para administrar clubes deportivos. Nombre provisional.

## Puesta en marcha local
Requisitos: Node 22.12 o superior, pnpm 10 y Docker en ejecución.

```bash
pnpm install
pnpm local:setup  # Supabase local + .env.local + datos ficticios
pnpm dev       # http://localhost:3000
pnpm sim:pagos   # en otra terminal: simulador de Mercado Pago, http://localhost:4010
pnpm jobs --watch  # en otra terminal: correos al buzón de prueba, http://127.0.0.1:54324
```

## Demo gratis con un enlace
[Publicar la demo en Render](https://render.com/deploy?repo=https://github.com/aguusjv/Gestionfutbol/tree/demo-gratis). Pide una cuenta gratuita y permiso para leer este repositorio. Después queda en un enlace común, que también abre en el celular, con un botón para entrar como cada rol.

- Es una sola imagen (`demo/Dockerfile`) con la base, las cuentas, la aplicación, el buzón y el simulador de pagos adentro. La configura `render.yaml`.
- Los datos son ficticios. Quien tenga el enlace puede entrar: no cargues datos reales.
- Se duerme sin visitas y vuelve con los datos originales. Las fechas de ejemplo son las del día en que se armó la imagen.
- En una computadora con Docker, `pnpm demo` hace lo mismo en http://localhost:8080.

## Cuentas locales
Todas usan la contraseña `clubes-local-2026` y sólo existen en tu base local. Si la cuenta pide un código, corré `pnpm code`: muestra el que vale en ese momento.

| Cuenta | Para ver |
|---|---|
| operador@plataforma.test | Alta y suspensión de clubes, planes y estado del sistema |
| admin@horizonte.test | Administración completa de Club Horizonte |
| secretaria@horizonte.test | Padrón, socios, familias, inscripciones, importador y legajos, reservas, espacios y comunicados |
| entrenador@horizonte.test | Ve Fútbol, sin fichas ni contactos. Organiza la Sub-13: asistencia, partidos y convocatorias |
| subcomision@horizonte.test | Subcomisión de vóley: pide y rinde gastos sólo de su disciplina |
| tesoreria@horizonte.test | Cuotas, cobros, cajas, gastos, conciliación, cierres e informes |
| porteria@horizonte.test | Consulta y registro de ingresos |
| directiva@horizonte.test | Comisión directiva: crea presupuestos y aprueba gastos |
| acosta@familias.test | Portal de Carolina Acosta (Mateo y Lucía): deuda, recibos, carnet, reservas y avisos |
| admin@parque.test, rios@familias.test | Club del Parque, independiente |

## Pruebas
```bash
pnpm lint && pnpm typecheck && pnpm test
pnpm test:integration
pnpm build && pnpm exec playwright install chromium && pnpm test:e2e
```

## Copias
```bash
pnpm backup         # copia cifrada en backups/
pnpm backup:check   # la restaura en un servidor aislado y compara
```

## Documentación
[Estado](docs/STATUS.md) · [Etapas](docs/ROADMAP.md) · [Producto](docs/PRODUCT.md) · [Arquitectura](docs/ARCHITECTURE.md) · [Modelo de datos](docs/DATA_MODEL.md) · [Seguridad](docs/SECURITY.md) · [Operación](docs/OPERATIONS.md) · [Decisiones](docs/DECISIONS.md) · [Brief](docs/BRIEF.md)
