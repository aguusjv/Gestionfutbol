import type { Metadata } from "next";
import { Inbox } from "@/components/inbox";
import { requireClub } from "@/lib/session";

export const metadata: Metadata = { title: "Avisos" };

export default async function PortalInbox({ params }: PageProps<"/portal/[club]/inbox">) {
  const { club, context } = await requireClub((await params).club);
  return <Inbox area="portal" slug={club.slug} context={context} shown={["announcements", "schedule", "reservations", "billing"]} />;
}
