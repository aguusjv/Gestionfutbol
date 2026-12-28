import type { ReactNode } from "react";

/** Marco de las pantallas sin sesión. */
export function Entry({ title, crest, children, brand }: {
  title: string; crest?: ReactNode; children: ReactNode; brand?: React.CSSProperties;
}) {
  return (
    <div style={brand} className="grid min-h-dvh grid-rows-[auto_1fr]">
      <div className="h-3 border-b-4 border-brand-2 bg-brand" />
      <main className="mx-auto w-full max-w-sm px-5 pb-12 pt-[12vh]">
        {crest && <div className="mb-5">{crest}</div>}
        <h1 className="mb-6 text-3xl">{title}</h1>
        {children}
      </main>
    </div>
  );
}
