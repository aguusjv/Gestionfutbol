import { requireFeature } from "@/lib/session";

export default async function Layout({ children, params }: LayoutProps<"/app/[club]/members/[id]/card">) {
  await requireFeature((await params).club, "gate");
  return children;
}
