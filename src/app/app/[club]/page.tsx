import { redirect } from "next/navigation";

export default async function ClubIndex({ params }: PageProps<"/app/[club]">) {
  redirect(`/app/${(await params).club}/dashboard`);
}
