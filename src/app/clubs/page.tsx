import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { Crest } from "@/components/crest";
import { Entry } from "@/components/entry";
import { buttonClass } from "@/components/ui";
import { getMyClubs, isPlatformAdmin } from "@/lib/session";
import { logout } from "@/modules/identity/actions";

export const metadata: Metadata = { title: "Tus clubes" };

export default async function ClubsPage() {
  if (await isPlatformAdmin()) redirect("/platform");
  const clubs = await getMyClubs();
  const entries = clubs.flatMap((club) => [
    ...(club.is_staff ? [{ club, href: `/app/${club.slug}/dashboard`, label: "Administración" }] : []),
    ...(club.has_portal ? [{ club, href: `/portal/${club.slug}`, label: "Portal de familias" }] : []),
  ]);
  if (entries.length === 1) redirect(entries[0]!.href);
  return (
    <Entry title={entries.length ? "¿A dónde querés entrar?" : "Tu cuenta no tiene accesos activos"}>
      {entries.length === 0 && <p className="mb-6 text-muted">Pedile a tu club que te invite de nuevo.</p>}
      <ul className="mb-6 grid gap-2">
        {entries.map(({ club, href, label }) => (
          <li key={href}>
            <Link href={href} className="flex items-center gap-4 rounded-md border border-line bg-surface p-3 hover:border-ink">
              <Crest name={club.name} primary={club.primary_color} secondary={club.secondary_color} pattern={club.crest_pattern} />
              <span><span className="block font-semibold">{club.name}</span><span className="text-sm text-muted">{label}</span></span>
            </Link>
          </li>
        ))}
      </ul>
      <form action={logout}><button className={buttonClass("ghost")}>Cerrar sesión</button></form>
    </Entry>
  );
}
