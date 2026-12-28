"use client";
import clsx from "clsx";
import Link from "next/link";
import { usePathname } from "next/navigation";

export function Tabs({ label, items }: { label: string; items: { href: string; label: string }[] }) {
  const pathname = usePathname();
  return (
    <nav aria-label={label} className="-mt-2 mb-6 overflow-x-auto border-b border-line">
      <ul className="flex gap-3 sm:gap-6">
        {items.map(({ href, label: text }) => (
          <li key={href}>
            <Link href={href} aria-current={pathname === href ? "page" : undefined}
              className={clsx("-mb-px flex min-h-11 items-center whitespace-nowrap border-b-4 font-semibold",
                pathname === href ? "border-brand text-ink" : "border-transparent text-muted hover:text-ink")}>{text}</Link>
          </li>
        ))}
      </ul>
    </nav>
  );
}
