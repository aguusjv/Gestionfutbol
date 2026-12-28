import { setEnrollmentStatus } from "@/modules/sports/actions";
import type { EnrollmentStatus } from "@/modules/sports/schema";
import { ActionForm, ConfirmAction, Submit } from "./action-form";

type Target = "active" | "waitlisted" | "suspended" | "finished" | "cancelled";
type Step = { status: Target; label: string; question?: string };

const cancel: Step = { status: "cancelled", label: "Cancelar", question: "Se cancela la inscripción y queda en el historial." };
const finish: Step = { status: "finished", label: "Finalizar", question: "Se libera el lugar y la inscripción queda en el historial." };
const steps: Partial<Record<EnrollmentStatus, Step[]>> = {
  requested: [{ status: "active", label: "Aceptar" }, { status: "waitlisted", label: "Pasar a lista de espera" },
    { status: "cancelled", label: "Rechazar", question: "La familia ve el pedido como cancelado." }],
  waitlisted: [{ status: "active", label: "Dar el lugar" }, cancel],
  active: [{ status: "suspended", label: "Suspender", question: "Conserva el lugar mientras esté suspendida." }, finish],
  suspended: [{ status: "active", label: "Reactivar" }, finish],
};

/** Los pasos posibles según el estado. La base vuelve a controlar cupo y transición. */
export function EnrollmentActions({ slug, id, status, person }: { slug: string; id: string; status: EnrollmentStatus; person: string }) {
  const action = setEnrollmentStatus.bind(null, slug);
  return (
    <div className="flex flex-wrap items-start gap-x-5">
      {steps[status]?.map((step) => step.question ? (
        <ConfirmAction key={step.status} action={action} fields={{ id, status: step.status }} label={step.label}
          question={step.question} reason="Motivo" confirmLabel="Confirmar" />
      ) : (
        <ActionForm key={step.status} action={action}>
          <input type="hidden" name="id" value={id} /><input type="hidden" name="status" value={step.status} />
          <Submit variant="ghost">{step.label}<span className="sr-only"> {person}</span></Submit>
        </ActionForm>
      ))}
    </div>
  );
}
