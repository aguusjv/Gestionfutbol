import { requireFeature } from "@/lib/session";

export default async function Layout({ children, params }: LayoutProps<"/portal/[club]/people/[id]/card">) {
  await requireFeature((await params).club, "gate");
  return children;
}
