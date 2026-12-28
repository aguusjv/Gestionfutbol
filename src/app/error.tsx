"use client";
import { buttonClass } from "@/components/ui";

export default function ErrorPage({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <main className="mx-auto grid min-h-dvh max-w-md content-center gap-4 p-6" role="alert">
      <h1 className="text-3xl">No pudimos cargar la página</h1>
      <p className="text-muted">Tus datos guardados están a salvo. Probá de nuevo; si sigue, pasale este código a soporte: {error.digest ?? "sin código"}.</p>
      <button type="button" onClick={reset} className={buttonClass("primary", "justify-self-start")}>Reintentar</button>
    </main>
  );
}
