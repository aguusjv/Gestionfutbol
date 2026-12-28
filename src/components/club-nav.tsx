"use client";
import { Building2, CalendarCheck, CalendarDays, CalendarRange, ClipboardList, HandCoins, DoorOpen, KeyRound, FileCheck, Home, IdCard, Landmark, MapPin, Megaphone, Menu, Package, ShieldCheck, Tags, Trophy, UserCog, Users, UsersRound, Wallet, X } from "lucide-react";
import clsx from "clsx";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState } from "react";

const icons = { home: Home, people: Users, families: UsersRound, sports: Trophy, documents: FileCheck, agenda: CalendarDays, calendar: CalendarRange, reservations: CalendarCheck, spaces: MapPin, announcements: Megaphone, records: IdCard, billing: Wallet, treasury: Landmark, expenses: HandCoins, gate: DoorOpen, access: KeyRound, club: Building2, catalog: Tags, users: UserCog, roles: ShieldCheck, plan: Package, audit: ClipboardList };
export type NavItem = { href: string; label: string; icon: keyof typeof icons };

export function ClubNav({ items }: { items: NavItem[] }) {
  const pathname = usePathname();
  const [open, setOpen] = useState(false);
  // El más específico: /settings/users no debe marcar también /settings.
  const active = items.filter((i) => pathname === i.href || pathname.startsWith(`${i.href}/`))
    .sort((a, b) => b.href.length - a.href.length)[0]?.href;
  return (
    <>
      <button type="button" aria-expanded={open} aria-controls="club-nav" onClick={() => setOpen(!open)}
        className="inline-flex min-h-11 items-center gap-2 rounded-md px-3 font-semibold md:hidden">
        {open ? <X size={20} aria-hidden /> : <Menu size={20} aria-hidden />} Menú
      </button>
      <nav id="club-nav" aria-label="Secciones" onKeyDown={(e) => e.key === "Escape" && setOpen(false)}
        className={clsx("w-full md:block", open ? "block" : "hidden")}>
        <ul className="grid gap-1 py-2">
          {items.map(({ href, label, icon }) => {
            const Icon = icons[icon];
            const current = href === active;
            return (
              <li key={href}>
                <Link href={href} aria-current={current ? "page" : undefined} onClick={() => setOpen(false)}
                  className={clsx("flex min-h-11 items-center gap-3 border-l-4 px-3 font-medium",
                    current ? "border-brand-2 bg-black/20 font-bold" : "border-transparent hover:bg-black/10")}>
                  <Icon size={18} aria-hidden /> {label}
                </Link>
              </li>
            );
          })}
        </ul>
      </nav>
    </>
  );
}
