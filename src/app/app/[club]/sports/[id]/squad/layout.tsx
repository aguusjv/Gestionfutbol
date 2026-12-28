import { requireFeature } from "@/lib/session";

export default async function Layout({ children, params }: LayoutProps<"/app/[club]/sports/[id]/squad">) {
  await requireFeature((await params).club, "teams");
  return children;
}
