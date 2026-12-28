import Link from "next/link";
import { buttonClass } from "@/components/ui";

export default function NotFound() {
  return (
    <main className="mx-auto grid min-h-dvh max-w-md content-center gap-4 p-6">
      <h1 className="text-3xl">No encontramos esta página</h1>
      <p className="text-muted">Puede que el enlace esté mal o que tu cuenta no tenga acceso.</p>
      <Link href="/" className={buttonClass("primary", "justify-self-start")}>Volver al inicio</Link>
    </main>
  );
}
