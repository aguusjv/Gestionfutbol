import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { InboxLink } from "@/components/inbox";
import { Crest } from "@/components/crest";
import { brandStyle } from "@/lib/color";
import { getMyClubs, requireClub } from "@/lib/session";
import { logout } from "@/modules/identity/actions";

export async function generateMetadata({ params }: LayoutProps<"/portal/[club]">): Promise<Metadata> {
  const { club } = await requireClub((await params).club);
  return { title: { default: club.name, template: `%s · ${club.name}` } };
}

export default async function PortalLayout({ children, params }: LayoutProps<"/portal/[club]">) {
  const { club, context } = await requireClub((await params).club);
  if (!club.has_portal) notFound();
  const elsewhere = (await getMyClubs()).length > 1 || club.is_staff;
  return (
    <div style={brandStyle(club.primary_color, club.secondary_color)} className="min-h-dvh">
      <header className="on-brand border-b-4 border-brand-2 bg-brand text-on-brand">
        <div className="mx-auto flex max-w-2xl items-center justify-between gap-3 px-4 py-3">
          <Link href={`/portal/${club.slug}`} className="flex min-w-0 items-center gap-3">
            <Crest name={club.name} primary={club.primary_color} secondary={club.secondary_color} pattern={club.crest_pattern} size={38} />
            <span className="truncate text-lg font-bold [font-stretch:84%]">{club.name}</span>
          </Link>
          <InboxLink area="portal" slug={club.slug} context={context} />
        </div>
      </header>
      <main className="mx-auto max-w-2xl px-4 py-6">
        {children}
        <footer className="mt-10 flex flex-wrap gap-x-6 text-brand-text">
          {elsewhere && <Link href="/clubs" className="inline-flex min-h-11 items-center underline underline-offset-4">Cambiar de club</Link>}
          <Link href="/security" className="inline-flex min-h-11 items-center underline underline-offset-4">Seguridad</Link>
          <form action={logout}><button className="min-h-11 underline underline-offset-4">Cerrar sesión</button></form>
        </footer>
      </main>
    </div>
  );
}
