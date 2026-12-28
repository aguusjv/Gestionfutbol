import clsx from "clsx";
import Link from "next/link";
import type { ReactNode } from "react";

type Variant = "primary" | "secondary" | "danger" | "ghost";

export const buttonClass = (variant: Variant = "primary", extra?: string) =>
  clsx(
    "inline-flex min-h-11 items-center justify-center gap-2 rounded-md text-sm font-semibold transition-colors disabled:opacity-60",
    variant !== "ghost" && "px-4",
    variant === "primary" && "bg-brand text-on-brand hover:brightness-110",
    variant === "secondary" && "border border-field bg-surface hover:bg-ground",
    variant === "danger" && "border border-danger bg-surface text-danger hover:bg-danger-soft",
    variant === "ghost" && "text-brand-text underline-offset-4 hover:underline",
    extra,
  );

export function PageHeader({ title, back, children }: {
  title: string; back?: { href: string; label: string }; children?: ReactNode;
}) {
  return (
    <header className="mb-6 flex flex-wrap items-end justify-between gap-x-6 gap-y-3">
      <div>
        {back && (
          <nav aria-label="Ruta" className="mb-1 text-sm">
            <Link href={back.href} className="inline-flex min-h-6 items-center text-brand-text underline underline-offset-4">{back.label}</Link>
          </nav>
        )}
        <h1 className="text-3xl">{title}</h1>
      </div>
      {children && <div className="flex flex-wrap gap-2">{children}</div>}
    </header>
  );
}

export function Section({ title, description, children, id }: {
  title: string; description?: string; children: ReactNode; id?: string;
}) {
  return (
    <section id={id} className="mb-8 border-t-2 border-ink pt-4">
      <h2 className="text-xl">{title}</h2>
      {description && <p className="mt-1 max-w-prose text-muted">{description}</p>}
      <div className="mt-4">{children}</div>
    </section>
  );
}

export function Badge({ tone = "neutral", children }: { tone?: "ok" | "warn" | "danger" | "neutral"; children: ReactNode }) {
  return (
    <span className={clsx("inline-block whitespace-nowrap rounded-sm px-2 py-0.5 text-xs font-semibold",
      tone === "ok" && "bg-ok-soft text-ok", tone === "warn" && "bg-warn-soft text-warn",
      tone === "danger" && "bg-danger-soft text-danger", tone === "neutral" && "bg-line/60 text-ink")}>
      {children}
    </span>
  );
}

export function Empty({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <div className="rounded-md border border-dashed border-field px-5 py-8">
      <p className="font-semibold">{title}</p>
      {children && <div className="mt-1 text-muted">{children}</div>}
    </div>
  );
}

const control = "block min-h-11 w-full rounded-md border border-field bg-surface px-3 aria-invalid:border-danger aria-invalid:border-2";

type FieldShell = { label: string; name: string; id?: string; hint?: string; error?: string };

function Shell({ label, name, id = name, hint, error, children }: FieldShell & { children: ReactNode }) {
  return (
    <div className="min-w-0">
      <label htmlFor={id} className="mb-1 block text-sm font-semibold">{label}</label>
      {children}
      {hint && !error && <p id={`${id}-hint`} className="mt-1 text-sm text-muted">{hint}</p>}
      {error && <p id={`${id}-error`} className="mt-1 text-sm font-semibold text-danger">{error}</p>}
    </div>
  );
}

const describedBy = ({ name, id = name, hint, error }: FieldShell) =>
  error ? `${id}-error` : hint ? `${id}-hint` : undefined;

export function Field({ label, name, id = name, hint, error, className, ...input }: FieldShell & React.ComponentProps<"input">) {
  const shell = { label, name, id, hint, error };
  return (
    <Shell {...shell}>
      <input id={id} name={name} aria-invalid={error ? true : undefined} aria-describedby={describedBy(shell)}
        className={clsx(control, className)} {...input} />
    </Shell>
  );
}

export function TextArea({ label, name, id = name, hint, error, ...input }: FieldShell & React.ComponentProps<"textarea">) {
  const shell = { label, name, id, hint, error };
  return (
    <Shell {...shell}>
      <textarea id={id} name={name} aria-invalid={error ? true : undefined} aria-describedby={describedBy(shell)} className={clsx(control, "py-2")} {...input} />
    </Shell>
  );
}

export function Select({ label, name, id = name, hint, error, options, placeholder, ...select }:
  FieldShell & { options: { value: string; label: string }[]; placeholder?: string } & React.ComponentProps<"select">) {
  const shell = { label, name, id, hint, error };
  return (
    <Shell {...shell}>
      <select id={id} name={name} aria-invalid={error ? true : undefined} aria-describedby={describedBy(shell)} className={control} {...select}>
        {placeholder !== undefined && <option value="">{placeholder}</option>}
        {options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
      </select>
    </Shell>
  );
}
