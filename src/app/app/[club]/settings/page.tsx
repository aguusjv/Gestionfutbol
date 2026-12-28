import type { Metadata } from "next";
import { ClubForm } from "@/components/club-form";
import { PageHeader } from "@/components/ui";
import { requireStaff } from "@/lib/session";
import { getSettings } from "@/modules/tenants/service";

export const metadata: Metadata = { title: "Datos del club" };

export default async function SettingsPage({ params }: PageProps<"/app/[club]/settings">) {
  const { club, context } = await requireStaff((await params).club, "settings.manage");
  const s = await getSettings(context);
  return (
    <>
      <PageHeader title="Datos del club" />
      <ClubForm slug={club.slug} settings={s} />
    </>
  );
}
