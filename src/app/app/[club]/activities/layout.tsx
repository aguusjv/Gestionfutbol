import { requireFeature } from "@/lib/session";

export default async function Layout({ children, params }: LayoutProps<"/app/[club]/activities">) {
  await requireFeature((await params).club, "teams");
  return children;
}
