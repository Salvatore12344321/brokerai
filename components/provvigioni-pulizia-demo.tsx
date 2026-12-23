"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { eliminaAlberiCompagnieAction } from "@/app/actions/nodi-provvigionali";

const DEMO = ["Solaria", "Veritas"];
const FLAG = "brokerai-pulizia-solaria-veritas-v1";

/** Una tantum: rimuove alberi Solaria/Veritas creati da mismatch su PDF di prova. */
export function ProvvigioniPuliziaDemo() {
  const router = useRouter();
  const [msg, setMsg] = useState("");

  useEffect(() => {
    if (typeof window === "undefined") return;
    if (sessionStorage.getItem(FLAG) === "1") return;
    sessionStorage.setItem(FLAG, "1");
    void (async () => {
      const result = await eliminaAlberiCompagnieAction(DEMO);
      if (result.ok && (result.aggiornati ?? 0) > 0) {
        setMsg(result.message);
        router.refresh();
      }
    })();
  }, [router]);

  if (!msg) return null;
  return (
    <p className="rounded-2xl bg-[#e7f2ea] px-4 py-3 text-sm text-[#1f6b4a]" role="status">
      {msg}
    </p>
  );
}
