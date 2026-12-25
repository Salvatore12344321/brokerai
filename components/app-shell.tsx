"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState } from "react";
import { signOutFromForm } from "@/app/actions/auth";

const items = [
  { href: "/anagrafiche", label: "Anagrafiche" },
  { href: "/", label: "Dashboard" },
  { href: "/provvigioni", label: "Provvigioni" },
  { href: "/polizze", label: "Polizze" },
  { href: "/lavorazione", label: "Lavorazione" },
  { href: "/libreria", label: "Libreria Prodotti / Fascicoli" },
  { href: "/clienti", label: "Clienti" },
  { href: "/sinistri", label: "Sinistri" },
  { href: "/statistiche", label: "Incassi" },
  { href: "/estratto-conto", label: "Estratto Conto" },
];

const azioni = ["Prenota una prova", "Visualizza video", "Contattaci"] as const;

function avvisaFunzioneDisabilitata() {
  window.alert("Attenzione funzionalità disabilitata.");
}

export function AppShell({
  children,
  wide = false,
  banner,
}: {
  children: React.ReactNode;
  wide?: boolean;
  banner?: React.ReactNode;
}) {
  const pathname = usePathname();
  const [open, setOpen] = useState(false);
  const full = wide || pathname.startsWith("/provvigioni");

  return (
    <div className="min-h-full bg-[#f3efe6] text-[#1c1915]">
      <aside className="fixed inset-y-0 left-0 z-30 hidden w-64 flex-col bg-[#14222e] text-[#f6f1e8] md:flex">
        <Brand />
        <Nav pathname={pathname} />
        <SignOutButton />
      </aside>

      <header className="sticky top-0 z-40 flex items-center justify-between gap-3 border-b border-[#14222e]/10 bg-[#f7f3eb]/95 px-4 py-3 backdrop-blur md:hidden">
        <Brand compact />
        <div className="flex items-center gap-2">
          <SignOutButton light />
          <button
            type="button"
            className="rounded-full border border-[#14222e]/15 px-3 py-1.5 text-sm font-medium"
            aria-expanded={open}
            aria-controls="menu-mobile"
            onClick={() => setOpen((value) => !value)}
          >
            {open ? "Chiudi" : "Menu"}
          </button>
        </div>
      </header>
      {open ? (
        <div id="menu-mobile" className="border-b border-white/10 bg-[#14222e] px-3 py-3 md:hidden">
          <Nav pathname={pathname} onNavigate={() => setOpen(false)} />
        </div>
      ) : null}

      <div className="md:pl-64">
        {banner ? <div className="px-4 pt-4 sm:px-6 md:px-8">{banner}</div> : null}
        <div className="border-b border-[#14222e]/10 bg-[#f7f3eb] px-4 py-3 sm:px-6 md:px-8">
          <div className="mx-auto flex w-full max-w-6xl flex-wrap gap-2">
            {azioni.map((label) => (
              <button
                key={label}
                type="button"
                onClick={avvisaFunzioneDisabilitata}
                className="rounded-full border border-[#14222e]/15 bg-white px-4 py-2 text-sm font-semibold text-[#14222e]"
              >
                {label}
              </button>
            ))}
          </div>
        </div>
        <main
          className={`mx-auto w-full px-4 py-6 sm:px-6 md:px-8 md:py-10 ${
            full ? "max-w-[1600px]" : "max-w-6xl"
          }`}
        >
          {children}
        </main>
      </div>
    </div>
  );
}

function Brand({ compact = false }: { compact?: boolean }) {
  return (
    <div className={compact ? "" : "px-6 pb-2 pt-7"}>
      <p
        className={
          compact
            ? "font-serif text-xl tracking-tight text-[#14222e]"
            : "font-serif text-2xl tracking-tight"
        }
      >
        BrokerAI
      </p>
    </div>
  );
}

function SignOutButton({ light = false }: { light?: boolean }) {
  return (
    <form action={signOutFromForm} className={light ? "" : "mx-3 mb-6"}>
      <button
        type="submit"
        className={
          light
            ? "rounded-full bg-[#c45c26] px-4 py-2 text-sm font-semibold text-white"
            : "w-full rounded-full bg-[#c45c26] px-4 py-2.5 text-sm font-semibold text-white"
        }
      >
        Esci
      </button>
    </form>
  );
}

function Nav({
  pathname,
  onNavigate,
}: {
  pathname: string;
  onNavigate?: () => void;
}) {
  return (
    <nav className="flex flex-1 flex-col gap-1 px-3 py-4" aria-label="Sezioni">
      {items.map((item) => {
        const aperta = item.href === "/anagrafiche";
        const active = aperta && (pathname === "/anagrafiche" || pathname.startsWith("/anagrafiche/"));
        const className = `rounded-xl px-3 py-2.5 text-left text-sm font-medium ${
          active
            ? "bg-white/12 text-white shadow-[inset_3px_0_0_#c45c26]"
            : "text-[#d7cec2]"
        }`;
        if (!aperta) {
          return (
            <button
              key={item.href}
              type="button"
              aria-disabled="true"
              onClick={avvisaFunzioneDisabilitata}
              className={`${className} w-full`}
            >
              {item.label}
            </button>
          );
        }
        return (
          <Link
            key={item.href}
            href="/anagrafiche"
            aria-current={active ? "page" : undefined}
            onClick={onNavigate}
            className={`${className} transition-colors hover:bg-white/6 hover:text-white`}
          >
            {item.label}
          </Link>
        );
      })}
    </nav>
  );
}
