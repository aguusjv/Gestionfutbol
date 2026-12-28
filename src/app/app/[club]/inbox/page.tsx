import type { Metadata } from "next";
import { Inbox } from "@/components/inbox";
import { requireStaff } from "@/lib/session";

export const metadata: Metadata = { title: "Avisos" };

export default async function StaffInbox({ params }: PageProps<"/app/[club]/inbox">) {
  const { club, context, canSomewhere } = await requireStaff((await params).club);
  return <Inbox area="app" slug={club.slug} context={context} shown={canSomewhere("budgets.read") ? ["announcements", "expenses"] : ["announcements"]} />;
}
