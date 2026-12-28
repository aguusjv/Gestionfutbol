import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Badge, Empty, PageHeader, Section } from "@/components/ui";
import { formatDateTime } from "@/lib/format";
import { isPlatformAdmin, requireAccount } from "@/lib/session";
import { getStatus, type HeartbeatName, lateness } from "@/modules/operations/service";

export const metadata: Metadata = { title: "Estado del sistema" };

const events: Record<string, string> = {
  action_failed: "Falló una operación", api_failed: "Falló una descarga", request_failed: "Falló una página", job_failed: "Falló un proceso de fondo",
  mail_failed: "No salió un correo", health_failed: "La base no respondió", jobs_failed: "Fallaron los procesos de fondo", recovery_failed: "Falló la recuperación de contraseña",
  online_failed: "Falló una consulta a Mercado Pago",
  overflow: "Demasiados errores distintos en una hora",
};
const when = (value: string | null | undefined) => (value ? formatDateTime(new Date(value)) : "Nunca");

export default async function StatusPage() {
  const { userId } = await requireAccount();
  if (!(await isPlatformAdmin())) notFound();
  const [status, late] = await Promise.all([getStatus(userId), lateness()]);
  const { mail, heartbeats } = status;
  const processes: { name: HeartbeatName; label: string; expected: string; late: boolean }[] = [
    { name: "jobs", label: "Procesos de fondo", expected: "Cada pocos minutos", late: late.jobs },
    { name: "backup", label: "Copia de seguridad", expected: "Una por día", late: late.backup },
    { name: "restore_check", label: "Ensayo de restauración", expected: "Una vez por mes", late: !heartbeats.restore_check?.ok_at },
  ];
  return (
    <main className="mx-auto max-w-4xl px-4 py-8">
      <PageHeader title="Estado del sistema" back={{ href: "/platform", label: "Clubes de la plataforma" }} />
      <Section title="Alertas">
        {status.alerts.length === 0 ? <Empty title="No hay alertas." /> : (
          <ul className="divide-y divide-line">
            {status.alerts.map((a) => (
              <li key={a.id} className="flex flex-wrap items-center gap-x-3 py-2">
                {a.resolved_at ? <Badge>Resuelta</Badge> : <Badge tone="danger">Abierta</Badge>}
                <span>{a.summary}</span>
                <span className="text-sm text-muted">Desde el {when(a.opened_at)}{a.resolved_at && `, hasta el ${when(a.resolved_at)}`}</span>
              </li>
            ))}
          </ul>
        )}
      </Section>
      <Section title="Procesos">
        <ul className="divide-y divide-line">
          {processes.map((p) => {
            const beat = heartbeats[p.name];
            const failing = beat?.failed_at && (!beat.ok_at || beat.failed_at > beat.ok_at);
            return (
              <li key={p.name} className="flex flex-wrap items-center gap-x-3 py-2">
                <strong>{p.label}</strong>
                {failing ? <Badge tone="danger">Falló la última vez</Badge> : p.late ? <Badge tone="warn">Atrasado</Badge> : <Badge tone="ok">Al día</Badge>}
                <span className="text-sm text-muted">Último correcto: {when(beat?.ok_at)}. {p.expected}.</span>
              </li>
            );
          })}
        </ul>
      </Section>
      <Section title="Correos">
        <p>{mail.waiting} en espera, {mail.sent} enviados y {mail.failed} fallidos en los últimos 7 días.</p>
      </Section>
      <Section title="Errores de los últimos 7 días" description="Agrupados y sin datos personales. El código es el que ve la persona en pantalla.">
        {status.errors.length === 0 ? <Empty title="No hubo errores." /> : (
          <ul className="divide-y divide-line">
            {status.errors.map((e) => (
              <li key={`${e.event}${e.kind}${e.place}`} className="py-2">
                <strong>{events[e.event] ?? e.event}</strong> <span className="text-sm">{e.hits === 1 ? "1 vez" : `${e.hits} veces`}, la última el {when(e.last_at)}</span>
                <p className="break-all text-sm text-muted">{[e.kind, e.place !== "-" && e.place, e.last_code && `código ${e.last_code}`].filter(Boolean).join(" · ")}</p>
              </li>
            ))}
          </ul>
        )}
      </Section>
    </main>
  );
}
