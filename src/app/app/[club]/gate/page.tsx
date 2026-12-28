import type { Metadata } from "next";
import { GateDesk } from "@/components/gate-desk";
import { Badge, Empty, PageHeader, Section } from "@/components/ui";
import { formatDateTime } from "@/lib/format";
import { requireStaff } from "@/lib/session";
import { consult, registerAccess, searchGate } from "@/modules/gate/actions";
import { gateResults } from "@/modules/gate/schema";
import { listGateLog } from "@/modules/gate/service";

export const metadata: Metadata = { title: "Portería" };

export default async function GatePage({ params }: PageProps<"/app/[club]/gate">) {
  const { club, context } = await requireStaff((await params).club, "gate.use");
  const log = await listGateLog(context);
  return (
    <>
      <PageHeader title="Portería" />
      <GateDesk consult={consult.bind(null, club.slug)} search={searchGate.bind(null, club.slug)} register={registerAccess.bind(null, club.slug)} />
      <Section title="Movimientos de hoy">
        {log.length === 0 ? <Empty title="Todavía no hay movimientos." /> : (
          <ul className="divide-y divide-line">
            {log.map((e) => (
              <li key={e.id} className="flex flex-wrap items-center gap-x-3 py-2">
                <span className="text-sm tabular-nums text-muted">{formatDateTime(e.created_at)}</span> <strong>{e.person}</strong>
                {e.entered ? <Badge tone="ok">Ingresó</Badge> : <Badge>No ingresó</Badge>} <span className="text-sm text-muted">{gateResults[e.result]}</span>
              </li>
            ))}
          </ul>
        )}
      </Section>
    </>
  );
}
