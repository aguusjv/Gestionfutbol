import { useId } from "react";
import { readableOn } from "@/lib/color";

const SHIELD = "M3 3h34v22c0 9-8 15-17 18C11 40 3 34 3 25z";

const shapes: Record<string, string> = {
  plain: "",
  halves: "M20 0h20v46H20z",
  stripes: "M9 0h7v46H9zM24 0h7v46h-7z",
  hoops: "M0 9h40v8H0zM0 25h40v8H0z",
  sash: "M0 0h12l28 32v14h-8L0 10z",
};

export function initials(name: string) {
  const words = name.replace(/^(club|asociación|sociedad)\s+/i, "").split(/\s+/).filter((w) => !/^(de|del|la|las|los|el|y)$/i.test(w));
  return words.slice(0, 2).map((w) => w[0]).join("").toUpperCase();
}

/** Escudo generado con los colores del club. Decorativo: el nombre va siempre al lado. */
export function Crest({ name, primary, secondary, pattern, size = 40 }: {
  name: string; primary: string; secondary: string; pattern: string; size?: number;
}) {
  const clip = useId();
  return (
    <svg viewBox="0 0 40 46" width={size} height={(size * 46) / 40} aria-hidden="true" className="shrink-0">
      <clipPath id={clip}><path d={SHIELD} /></clipPath>
      <g clipPath={`url(#${clip})`}>
        <rect width="40" height="46" fill={primary} />
        <path d={shapes[pattern] ?? ""} fill={secondary} />
        <rect x="6" y="13.5" width="28" height="15" rx="1.5" fill={primary} />
        <text x="20" y="25.5" textAnchor="middle" fontSize="12.5" fontWeight="800" fill={readableOn(primary)}>{initials(name)}</text>
      </g>
      <path d={SHIELD} fill="none" stroke="#fff" strokeWidth="1.5" />
      <path d="M2 2h36v23c0 9.7-8.5 16-18 19.2C10.5 41 2 34.7 2 25z" fill="none" stroke="#16201c" strokeOpacity=".55" strokeWidth=".8" />
    </svg>
  );
}
