"use client";

import { useEffect, useState, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import type { EmailOtpType } from "@supabase/supabase-js";
import { CampoPassword } from "@/components/campo-password";
import { createClient } from "@/utils/supabase/client";

export function AuthLink({ fallback }: { fallback: ReactNode }) {
  const router = useRouter();
  const [phase, setPhase] = useState<"check" | "idle" | "recovery" | "saving" | "error">("idle");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const url = new URL(window.location.href);
    const code = url.searchParams.get("code");
    const tokenHash = url.searchParams.get("token_hash");
    const type = url.searchParams.get("type");
    const hash = new URLSearchParams(window.location.hash.replace(/^#/, ""));
    const accessToken = hash.get("access_token");
    const kind = type || hash.get("type");
    if (!code && !tokenHash && !accessToken) return;
    setPhase("check");

    const supabase = createClient();
    let recovery = kind === "recovery" || window.sessionStorage.getItem("brokerai-recupero") === "1";
    const { data: listener } = supabase.auth.onAuthStateChange((event) => {
      if (event === "PASSWORD_RECOVERY") recovery = true;
    });
    async function enter() {
      try {
        if (code) {
          const exchanged = await supabase.auth.exchangeCodeForSession(code);
          if (exchanged.error) {
            setError("Il link è scaduto oppure è già stato usato. Dalla pagina di accesso chiedine un altro e aprilo una sola volta.");
            setPhase("error");
            return;
          }
        } else if (tokenHash && type) {
          const verified = await supabase.auth.verifyOtp({
            token_hash: tokenHash,
            type: type as EmailOtpType,
          });
          if (verified.error) {
            setError("Il link è scaduto oppure è già stato usato. Dalla pagina di accesso chiedine un altro e aprilo una sola volta.");
            setPhase("error");
            return;
          }
        } else {
          const session = await supabase.auth.getSession();
          if (session.error || !session.data.session) {
            setError("Il link non ha aperto l'accesso. Dalla pagina di accesso chiedine un altro.");
            setPhase("error");
            return;
          }
        }
        window.history.replaceState({}, "", "/");
        if (recovery) {
          window.sessionStorage.removeItem("brokerai-recupero");
          setPhase("recovery");
          return;
        }
        router.refresh();
      } finally {
        listener.subscription.unsubscribe();
      }
    }
    void enter();
  }, [router]);

  async function savePassword() {
    if (password.length < 6) {
      setError("La password deve avere almeno 6 caratteri.");
      return;
    }
    setPhase("saving");
    setError(null);
    const supabase = createClient();
    const updated = await supabase.auth.updateUser({ password });
    if (updated.error) {
      setError("La password non è stata aggiornata. Torna all'accesso e chiedi un nuovo link.");
      setPhase("recovery");
      return;
    }
    router.refresh();
  }

  if (phase === "idle") return fallback;
  if (phase === "check") {
    return <p className="rounded-2xl bg-white px-6 py-8 text-sm text-[#5c6b7a]">Apertura del link…</p>;
  }
  if (phase === "recovery" || phase === "saving") {
    return (
      <form
        className="rounded-2xl bg-white px-5 py-6 sm:px-6"
        onSubmit={(event) => {
          event.preventDefault();
          void savePassword();
        }}
      >
        <h2 className="text-2xl font-semibold text-[#0a192f]">Nuova password</h2>
        <p className="mt-3 text-base leading-7 text-[#5e584f]">
          Il link di reset è valido. Scrivi la password con cui entrerai in BrokerAI.
        </p>
        <div className="mt-6 text-sm font-medium text-[#14222e]">
          <label htmlFor="nuova-password-link">Password</label>
          <CampoPassword
            id="nuova-password-link"
            autoComplete="new-password"
            value={password}
            onChange={setPassword}
            minLength={6}
          />
        </div>
        {error ? (
          <p className="mt-3 text-sm font-medium text-[#9f1d1d]" role="alert">
            {error}
          </p>
        ) : null}
        <button
          type="submit"
          disabled={phase === "saving"}
          className="mt-4 w-full rounded-full bg-[#0a192f] px-4 py-3 text-sm font-semibold tracking-wide text-white disabled:opacity-60"
        >
          {phase === "saving" ? "Salvataggio…" : "SALVA E ENTRA"}
        </button>
      </form>
    );
  }
  return (
    <div className="rounded-2xl bg-white px-5 py-6">
      <p className="text-sm font-medium text-[#9f1d1d]" role="alert">
        {error}
      </p>
      <button
        type="button"
        className="mt-4 text-sm font-medium text-[#0a192f] underline-offset-2 hover:underline"
        onClick={() => setPhase("idle")}
      >
        Torna all&apos;accesso
      </button>
    </div>
  );
}
