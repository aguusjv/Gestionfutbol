import { renderSVG } from "uqr";
import { brandStyle } from "@/lib/color";
import type { Club } from "@/lib/session";
import { Crest } from "./crest";

/** Carnet digital. El código sólo identifica la credencial: no lleva datos de la persona. */
export function MemberCard({ club, name, number, token }: { club: Club; name: string; number: number | null; token: string }) {
  const svg = renderSVG(token, { ecc: "M", border: 3 });
  return (
    <div style={brandStyle(club.primary_color, club.secondary_color)} className="max-w-sm overflow-hidden rounded-md border-b-8 border-brand-2 bg-brand p-5 text-on-brand">
      <div className="flex items-center gap-3">
        <Crest name={club.name} primary={club.primary_color} secondary={club.secondary_color} pattern={club.crest_pattern} size={48} />
        <p className="text-lg font-bold [font-stretch:84%]">{club.name}</p>
      </div>
      <p className="mt-5 text-3xl font-bold leading-tight [font-stretch:80%]">{name}</p>
      {number !== null && <p className="mt-1 text-lg tabular-nums">Socio N.º {number}</p>}
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={`data:image/svg+xml;base64,${Buffer.from(svg).toString("base64")}`} alt="Código para mostrar en portería" className="mt-5 aspect-square w-full rounded-sm bg-white" />
    </div>
  );
}
