"use client";
import clsx from "clsx";
import { useState } from "react";
import type { ActionState } from "@/lib/action";
import { type AttendanceStatus, attendanceStatus } from "@/modules/teams/schema";
import { ActionForm, Submit } from "./action-form";
import { buttonClass } from "./ui";

type Row = { id: string; name: string; shirt: number | null; status: AttendanceStatus | null };
const tones: Record<AttendanceStatus, string> = {
  present: "has-checked:border-ok has-checked:bg-ok-soft has-checked:text-ok", absent: "has-checked:border-danger has-checked:bg-danger-soft has-checked:text-danger",
  justified: "has-checked:border-warn has-checked:bg-warn-soft has-checked:text-warn",
};

/** Pasar lista con el pulgar: un toque por persona, y sólo se envía lo marcado. */
export function AttendanceForm({ action, rows }: { action: (state: ActionState, form: FormData) => Promise<ActionState>; rows: Row[] }) {
  const [marks, setMarks] = useState<Record<string, AttendanceStatus | null>>(() => Object.fromEntries(rows.map((r) => [r.id, r.status])));
  const count = (status: AttendanceStatus) => rows.filter((r) => marks[r.id] === status).length;
  const pending = rows.filter((r) => !marks[r.id]).length;
  return (
    <ActionForm action={action} className="grid max-w-2xl gap-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="tabular-nums" aria-live="polite">{count("present")} presentes, {count("absent")} ausentes, {count("justified")} justificados{pending > 0 && `, ${pending} sin marcar`}</p>
        {pending > 0 && (
          <button type="button" className={buttonClass("secondary")}
            onClick={() => setMarks((m) => Object.fromEntries(rows.map((r) => [r.id, m[r.id] ?? "present"])))}>Marcar presentes a los que faltan</button>
        )}
      </div>
      <ul className="divide-y divide-line">
        {rows.map((r) => (
          <li key={r.id} className="py-2">
            <fieldset className="grid items-center gap-2 sm:grid-cols-[1fr_auto]">
              <legend className="float-left font-semibold sm:self-center">{r.shirt !== null && <span className="mr-2 text-muted tabular-nums">{r.shirt}</span>}{r.name}</legend>
              <div className="grid grid-cols-3 gap-1 sm:w-80">
                {(Object.keys(attendanceStatus) as AttendanceStatus[]).map((status) => (
                  <label key={status} className={clsx("flex min-h-11 cursor-pointer items-center justify-center rounded-md border border-field bg-surface px-1 text-sm font-semibold has-focus-visible:outline-2 has-focus-visible:outline-offset-2", tones[status])}>
                    <input type="radio" name={`attendance:${r.id}`} value={status} checked={marks[r.id] === status} onChange={() => setMarks((m) => ({ ...m, [r.id]: status }))} className="sr-only" />
                    {attendanceStatus[status]}
                  </label>
                ))}
              </div>
            </fieldset>
          </li>
        ))}
      </ul>
      <Submit className="justify-self-start">Guardar asistencia</Submit>
    </ActionForm>
  );
}
