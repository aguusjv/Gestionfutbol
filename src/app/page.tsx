import { redirect } from "next/navigation";
import { getAccount } from "@/lib/session";

export default async function Home() {
  redirect((await getAccount()) ? "/clubs" : "/login");
}
