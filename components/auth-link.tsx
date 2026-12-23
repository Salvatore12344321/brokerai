"use client";

import { useEffect, useState, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import type { EmailOtpType } from "@supabase/supabase-js";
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
    return <p className="rounded-[28px] bg-white px-6 py-8 text-sm text-[#5e584f]">Apertura del link…</p>;
  }
  if (phase === "recovery" || phase === "saving") {
    return (
      <form
        className="rounded-[28px] border border-[#14222e]/10 bg-white px-6 py-8 sm:px-8"
        onSubmit={(event) => {
          event.preventDefault();
          void savePassword();
        }}
      >
        <h2 className="font-serif text-3xl text-[#14222e]">Nuova password</h2>
        <p className="mt-3 text-base leading-7 text-[#5e584f]">
          Il link di reset è valido. Scrivi la password con cui entrerai in BrokerAI.
        </p>
        <label className="mt-6 block text-sm font-medium text-[#14222e]">
          Password
          <input
            className="mt-1 w-full rounded-xl border border-[#14222e]/15 px-3 py-2 font-normal"
            type="password"
            autoComplete="new-password"
            value={password}
            onChange={(event) => setPassword(event.target.value)}
            required
          />
        </label>
        {error ? (
          <p className="mt-3 text-sm font-medium text-[#9f1d1d]" role="alert">
            {error}
          </p>
        ) : null}
        <button
          type="submit"
          disabled={phase === "saving"}
          className="mt-4 w-full rounded-full bg-[#14222e] px-4 py-3 text-sm font-semibold tracking-wide text-white disabled:opacity-60"
        >
          {phase === "saving" ? "Salvataggio…" : "SALVA E ENTRA"}
        </button>
      </form>
    );
  }
  return (
    <div className="rounded-[28px] border border-[#14222e]/10 bg-white px-6 py-8">
      <p className="text-sm font-medium text-[#9f1d1d]" role="alert">
        {error}
      </p>
      <button
        type="button"
        className="mt-4 text-sm font-medium text-[#c45c26] underline-offset-2 hover:underline"
        onClick={() => setPhase("idle")}
      >
        Torna all&apos;accesso
      </button>
    </div>
  );
}
