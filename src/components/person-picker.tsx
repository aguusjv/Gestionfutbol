"use client";
import { useRef, useState } from "react";
import type { PersonOption } from "@/modules/people/actions";
import { buttonClass } from "./ui";

/** Buscador del padrón que deja elegir una persona. Quien lo usa guarda la elección. */
export function PersonPicker({ search, exclude = [], chosen, onChoose }: {
  search: (q: string) => Promise<PersonOption[]>; exclude?: string[];
  chosen: PersonOption | null; onChoose: (option: PersonOption | null) => void;
}) {
  const [options, setOptions] = useState<PersonOption[] | null>(null);
  const [failed, setFailed] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const latest = useRef(0);

  async function run() {
    const turn = ++latest.current;
    setFailed(false);
    onChoose(null);
    try {
      const found = await search(input.current?.value ?? "");
      if (turn === latest.current) setOptions(found.filter((o) => !exclude.includes(o.id)));
    } catch {
      setFailed(true);
    }
  }

  return (
    <div>
      <label htmlFor="person-search" className="mb-1 block text-sm font-semibold">Buscá por nombre o documento</label>
      <div className="flex gap-2">
        <input id="person-search" ref={input} type="search" className="min-h-11 min-w-0 flex-1 rounded-md border border-field bg-surface px-3"
          onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); void run(); } }} />
        <button type="button" onClick={() => void run()} className={buttonClass("secondary")}>Buscar</button>
      </div>
      <div aria-live="polite">
        {failed && <p className="mt-2 text-sm font-semibold text-danger">No pudimos buscar. Probá de nuevo.</p>}
        {options?.length === 0 && <p className="mt-2 text-sm text-muted">No hay personas activas con esos datos. Tiene que estar cargada en el padrón.</p>}
      </div>
      {options && options.length > 0 && (
        <fieldset className="mt-2 rounded-md border border-line bg-surface px-3 py-1">
          <legend className="sr-only">Resultados</legend>
          {options.map((o) => (
            <label key={o.id} className="flex min-h-11 items-center gap-2">
              <input type="radio" name="$choice" checked={chosen?.id === o.id} onChange={() => onChoose(o)} className="size-4" /> {o.label}
            </label>
          ))}
        </fieldset>
      )}
    </div>
  );
}
