import { requireFeature } from "@/lib/session";

export default async function Layout({ children, params }: LayoutProps<"/app/[club]/settings/access">) {
  await requireFeature((await params).club, "gate");
  return children;
}
