import type { Metadata } from "next";
import Link from "next/link";
import { ClubNav, type NavItem } from "@/components/club-nav";
import { InboxLink } from "@/components/inbox";
import { Crest } from "@/components/crest";
import { brandStyle } from "@/lib/color";
import { getMyClubs, requireStaff } from "@/lib/session";
import { logout } from "@/modules/identity/actions";

export async function generateMetadata({ params }: LayoutProps<"/app/[club]">): Promise<Metadata> {
  const { club } = await requireStaff((await params).club);
  return { title: { default: club.name, template: `%s · ${club.name}` } };
}

export default async function ClubLayout({ children, params }: LayoutProps<"/app/[club]">) {
  const { club, context, can, canSomewhere, has } = await requireStaff((await params).club);
  const clubs = await getMyClubs();
  const base = `/app/${club.slug}`;
  const items: (NavItem | false)[] = [
    { href: `${base}/dashboard`, label: "Inicio", icon: "home" },
    can("people.read") && { href: `${base}/members`, label: "Personas", icon: "people" },
    can("people.read") && { href: `${base}/families`, label: "Familias", icon: "families" },
    canSomewhere("enrollments.read") && { href: `${base}/sports`, label: "Categorías", icon: "sports" },
    has("teams") && canSomewhere("enrollments.read") && { href: `${base}/activities`, label: "Agenda deportiva", icon: "agenda" },
    (can("reservations.read") || has("teams") && canSomewhere("enrollments.read")) && { href: `${base}/calendar`, label: "Calendario", icon: "calendar" },
    can("reservations.read") && { href: `${base}/reservations`, label: "Reservas", icon: "reservations" },
    canSomewhere("announcements.manage") && { href: `${base}/announcements`, label: "Comunicados", icon: "announcements" },
    can("charges.read") && { href: `${base}/billing`, label: "Cuotas y pagos", icon: "billing" },
    can("cash.read") && { href: `${base}/treasury`, label: "Tesorería", icon: "treasury" },
    canSomewhere("budgets.read") && { href: `${base}/expenses`, label: "Gastos y presupuestos", icon: "expenses" },
    can("gate.use") && { href: `${base}/gate`, label: "Portería", icon: "gate" },
    can("documents.manage") && { href: `${base}/documents`, label: "Documentación", icon: "documents" },
    can("facilities.manage") && { href: `${base}/spaces`, label: "Espacios", icon: "spaces" },
    can("settings.manage") && { href: `${base}/settings`, label: "Datos del club", icon: "club" },
    can("settings.manage") && { href: `${base}/settings/catalog`, label: "Sedes y disciplinas", icon: "catalog" },
    can("settings.manage") && { href: `${base}/settings/records`, label: "Tipos de socio", icon: "records" },
    has("gate") && can("settings.manage") && { href: `${base}/settings/access`, label: "Reglas de ingreso", icon: "access" },
    can("users.read") && { href: `${base}/settings/users`, label: "Usuarios", icon: "users" },
    can("users.read") && { href: `${base}/settings/roles`, label: "Roles y permisos", icon: "roles" },
    can("settings.manage") && { href: `${base}/settings/plan`, label: "Plan", icon: "plan" },
    can("audit.read") && { href: `${base}/audit`, label: "Actividad", icon: "audit" },
  ];
  const elsewhere = clubs.length > 1 || club.has_portal;
  return (
    <div style={brandStyle(club.primary_color, club.secondary_color)} className="min-h-dvh md:grid md:grid-cols-[15.5rem_1fr]">
      <a href="#content" className="sr-only z-10 bg-surface p-3 focus:not-sr-only focus:absolute">Ir al contenido</a>
      <header className="on-brand flex flex-wrap items-center justify-between bg-brand px-2 py-2 text-on-brand md:sticky md:top-0 md:h-dvh md:flex-col md:flex-nowrap md:items-stretch md:justify-start md:overflow-y-auto md:px-0">
        <Link href={`${base}/dashboard`} className="flex min-w-0 items-center gap-3 px-2 py-1 md:px-4 md:py-4">
          <Crest name={club.name} primary={club.primary_color} secondary={club.secondary_color} pattern={club.crest_pattern} size={38} />
          <span className="min-w-0 truncate text-lg font-bold [font-stretch:84%]">{club.name}</span>
        </Link>
        <div className="ml-auto px-2 md:ml-0 md:px-4"><InboxLink area="app" slug={club.slug} context={context} /></div>
        <ClubNav items={items.filter((i) => i !== false)} />
        <div className="hidden px-4 py-4 text-sm md:mt-auto md:grid md:gap-1">
          <AccountLinks elsewhere={elsewhere} />
        </div>
      </header>
      <div className="min-w-0">
        <main id="content" className="mx-auto max-w-5xl px-4 py-6 md:px-8 md:py-8">{children}</main>
        <footer className="flex gap-6 px-4 pb-8 text-sm md:hidden"><AccountLinks elsewhere={elsewhere} /></footer>
      </div>
    </div>
  );
}

function AccountLinks({ elsewhere }: { elsewhere: boolean }) {
  return (
    <>
      {elsewhere && <Link href="/clubs" className="inline-flex min-h-11 items-center underline underline-offset-4">Cambiar de club</Link>}
      <Link href="/security" className="inline-flex min-h-11 items-center underline underline-offset-4">Seguridad</Link>
      <form action={logout}><button className="min-h-11 underline underline-offset-4">Cerrar sesión</button></form>
    </>
  );
}
