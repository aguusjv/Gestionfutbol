"use client";
import { Check, CircleHelp, X } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import type { ActionState } from "@/lib/action";
import type { GateAnswer } from "@/modules/gate/actions";
import { gateReasons, gateResults } from "@/modules/gate/schema";
import type { GatePerson } from "@/modules/gate/service";
import { ActionForm, Submit } from "./action-form";
import { buttonClass } from "./ui";

type By = { personId: string } | { token: string };
const tones = { allowed: "bg-ok text-white", review: "bg-warn-soft text-warn border-4 border-warn", denied: "bg-danger text-white" };
const icons = { allowed: Check, review: CircleHelp, denied: X };

export function GateDesk({ consult, search, register }: {
  consult: (by: By) => Promise<GateAnswer>; search: (q: string) => Promise<GatePerson[]>;
  register: (state: ActionState, form: FormData) => Promise<ActionState>;
}) {
  const [people, setPeople] = useState<GatePerson[] | null>(null);
  const [answer, setAnswer] = useState<GateAnswer | null>(null);
  const [method, setMethod] = useState<"qr" | "search">("search");
  const [scanning, setScanning] = useState(false);
  const [busy, setBusy] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const panel = useRef<HTMLDivElement>(null);

  const ask = useCallback(async (by: By) => {
    setScanning(false);
    setPeople(null);
    setMethod("token" in by ? "qr" : "search");
    setBusy(true);
    try {
      setAnswer(await consult(by));
    } catch {
      setAnswer({ error: "No hay conexión. No se pudo consultar: no des por válido el ingreso." });
    }
    setBusy(false);
  }, [consult]);

  useEffect(() => { if (answer) panel.current?.focus(); }, [answer]);

  async function find() {
    setAnswer(null);
    setBusy(true);
    try {
      setPeople(await search(input.current?.value ?? ""));
    } catch {
      setAnswer({ error: "No hay conexión. Probá de nuevo." });
    }
    setBusy(false);
  }

  const again = () => {
    setAnswer(null);
    setPeople(null);
    if (input.current) input.current.value = "";
    input.current?.focus();
  };

  const check = answer && "check" in answer ? answer.check : null;
  const Icon = check && icons[check.result];
  return (
    <div className="mb-8 grid max-w-2xl gap-5">
      {scanning ? <Scanner onCode={(token) => void ask({ token })} onClose={() => setScanning(false)} />
        : <button type="button" onClick={() => { setAnswer(null); setPeople(null); setScanning(true); }} className={buttonClass("primary", "min-h-16 text-lg")}>Escanear carnet</button>}

      <form role="search" onSubmit={(e) => { e.preventDefault(); void find(); }}>
        <label htmlFor="gate-q" className="mb-1 block font-semibold">O buscá por nombre, documento o número de socio</label>
        <div className="flex gap-2">
          <input id="gate-q" ref={input} type="search" autoComplete="off" className="min-h-14 min-w-0 flex-1 rounded-md border border-field bg-surface px-3 text-lg" />
          <button className={buttonClass("secondary", "min-h-14")}>Buscar</button>
        </div>
      </form>

      <div aria-live="polite" aria-busy={busy}>
        {busy && <p className="font-semibold">Consultando…</p>}
        {people?.length === 0 && <p className="font-semibold">No hay nadie con esos datos. Escribí al menos 3 letras, o el número de socio completo de 3 cifras o más.</p>}
        {people && people.length > 0 && (
          <ul className="grid gap-2">
            {people.map((p) => (
              <li key={p.id}>
                <button type="button" onClick={() => void ask({ personId: p.id })} className="flex min-h-14 w-full items-center justify-between gap-3 rounded-md border border-field bg-surface px-4 text-left hover:bg-ground">
                  <span className="text-lg font-semibold">{p.last_name}, {p.first_name}</span>
                  <span className="text-sm text-muted">{p.member_number ? `Socio ${p.member_number}` : p.document_tail ? `Documento terminado en ${p.document_tail}` : ""}</span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>

      {answer && (
        <div ref={panel} tabIndex={-1} role="group" aria-label="Resultado">
          {"error" in answer ? (
            <div className="rounded-md border-4 border-danger bg-surface p-5"><p className="text-xl font-bold">{answer.error}</p></div>
          ) : check && Icon && (
            <div className={`rounded-md p-5 ${tones[check.result]}`}>
              <p className="flex items-center gap-3 text-4xl font-bold [font-stretch:80%]"><Icon size={44} strokeWidth={3} aria-hidden /> {gateResults[check.result]}</p>
              <p className="mt-4 text-2xl font-semibold">{check.first_name} {check.last_name}</p>
              <p>{[check.member_number && `Socio ${check.member_number}`, check.birth_year && `nacido en ${check.birth_year}`].filter(Boolean).join(", ")}</p>
              <p className="mt-2 text-lg">{gateReasons[check.reason] ?? "Derivar a secretaría."}</p>
            </div>
          )}
          <div className="mt-3 flex flex-wrap items-start gap-3">
            {check && (
              <ActionForm key={`${check.person_id}-${check.result}`} action={register} className="grid gap-3">
                <input type="hidden" name="personId" value={check.person_id} /><input type="hidden" name="method" value={method} />
                <input type="hidden" name="entered" value={check.result === "denied" ? "no" : "yes"} />
                <Submit variant={check.result === "denied" ? "secondary" : "primary"} className="min-h-14 text-base">{check.result === "denied" ? "Registrar que no ingresó" : "Registrar ingreso"}</Submit>
              </ActionForm>
            )}
            <button type="button" onClick={again} className={buttonClass("secondary", "min-h-14")}>Consultar a otra persona</button>
          </div>
        </div>
      )}
    </div>
  );
}

function Scanner({ onCode, onClose }: { onCode: (code: string) => void; onClose: () => void }) {
  const video = useRef<HTMLVideoElement>(null);
  const [problem, setProblem] = useState<string | null>(null);

  useEffect(() => {
    let stopped = false;
    let stream: MediaStream | undefined;
    let timer: ReturnType<typeof setTimeout>;
    const start = async () => {
      if (!navigator.mediaDevices?.getUserMedia) throw new Error("sin cámara");
      const [{ default: read }, media] = await Promise.all([import("jsqr"), navigator.mediaDevices.getUserMedia({ video: { facingMode: "environment" } })]);
      stream = media;
      if (stopped) return media.getTracks().forEach((t) => t.stop());
      video.current!.srcObject = media;
      await video.current!.play();
      const canvas = document.createElement("canvas");
      const context = canvas.getContext("2d", { willReadFrequently: true })!;
      const scan = () => {
        const { videoWidth: w, videoHeight: h } = video.current ?? { videoWidth: 0, videoHeight: 0 };
        if (stopped) return;
        if (w && h) {
          const scale = Math.min(1, 640 / Math.max(w, h));
          canvas.width = Math.round(w * scale);
          canvas.height = Math.round(h * scale);
          context.drawImage(video.current!, 0, 0, canvas.width, canvas.height);
          const code = read(context.getImageData(0, 0, canvas.width, canvas.height).data, canvas.width, canvas.height, { inversionAttempts: "dontInvert" });
          if (code?.data) { stopped = true; return onCode(code.data); }
        }
        timer = setTimeout(scan, 150);
      };
      scan();
    };
    start().catch(() => { if (!stopped) setProblem("No pudimos usar la cámara. Revisá el permiso del navegador o buscá a la persona abajo."); });
    return () => {
      stopped = true;
      clearTimeout(timer);
      stream?.getTracks().forEach((t) => t.stop());
    };
  }, [onCode]);

  return (
    <div className="grid gap-3">
      {problem ? <p role="alert" className="rounded-md bg-danger-soft px-3 py-2 font-semibold text-danger">{problem}</p>
        : <video ref={video} muted playsInline aria-label="Cámara: apuntá al código del carnet" className="aspect-square w-full max-w-md rounded-md bg-ink object-cover" />}
      <button type="button" onClick={onClose} className={buttonClass("secondary", "justify-self-start")}>Cerrar la cámara</button>
    </div>
  );
}
