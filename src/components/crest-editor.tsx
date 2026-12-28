"use client";
import { useState } from "react";
import { brandStyle } from "@/lib/color";
import { crestPatterns } from "@/modules/tenants/schema";
import { Crest } from "./crest";

/** Colores y diseño del escudo, con vista previa. */
export function CrestEditor(props: { name: string; primary: string; secondary: string; pattern: string }) {
  const [primary, setPrimary] = useState(props.primary);
  const [secondary, setSecondary] = useState(props.secondary);
  const [pattern, setPattern] = useState(props.pattern);
  return (
    <fieldset className="grid gap-4 sm:col-span-2">
      <legend className="mb-2 text-sm font-semibold">Colores y escudo</legend>
      <div className="flex flex-wrap gap-6">
        {([["primaryColor", "Color principal", primary, setPrimary], ["secondaryColor", "Color secundario", secondary, setSecondary]] as const).map(([name, label, value, set]) => (
          <label key={name} className="flex items-center gap-3">
            <input type="color" name={name} value={value} onChange={(e) => set(e.target.value)} className="h-11 w-14 rounded-md border border-field bg-surface p-1" /> {label}
          </label>
        ))}
      </div>
      <div className="flex flex-wrap gap-2">
        {Object.entries(crestPatterns).map(([value, label]) => (
          <label key={value} className="grid justify-items-center gap-1 rounded-md border border-line bg-surface p-3 text-sm has-checked:border-2 has-checked:border-ink has-focus-visible:outline-3 has-focus-visible:outline-ink">
            <input type="radio" name="crestPattern" value={value} checked={pattern === value} onChange={() => setPattern(value)} className="sr-only" />
            <Crest name={props.name} primary={primary} secondary={secondary} pattern={value} size={44} /> {label}
          </label>
        ))}
      </div>
      <div style={brandStyle(primary, secondary)} className="flex items-center gap-3 rounded-md border-b-4 border-brand-2 bg-brand p-3 text-on-brand">
        <Crest name={props.name} primary={primary} secondary={secondary} pattern={pattern} />
        <span className="font-bold">Así se ve el menú de {props.name}</span>
      </div>
    </fieldset>
  );
}
