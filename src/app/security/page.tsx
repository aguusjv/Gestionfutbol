import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { Entry } from "@/components/entry";
import { SecondFactor } from "@/components/second-factor";
import { buttonClass } from "@/components/ui";
import { requireSession } from "@/lib/session";
import { logout } from "@/modules/identity/actions";
import { countRecoveryCodes } from "@/modules/identity/service";

export const metadata: Metadata = { title: "Seguridad de tu cuenta" };

export default async function SecurityPage() {
  const account = await requireSession();
  if (account.pending === "verify") redirect("/security/verify?next=/security");
  return (
    <Entry title={account.pending === "enroll" ? "Protegé tu cuenta" : "Seguridad de tu cuenta"}>
      <SecondFactor enrolled={account.enrolled} required={account.required} next="/clubs" codesLeft={account.enrolled ? await countRecoveryCodes(account.userId) : 0} />
      <div className="mt-8 flex flex-wrap gap-x-6 border-t border-line pt-4">
        {!account.pending && <Link href="/clubs" className={buttonClass("ghost")}>Volver</Link>}
        <form action={logout}><button className={buttonClass("ghost")}>Cerrar sesión</button></form>
      </div>
    </Entry>
  );
}
