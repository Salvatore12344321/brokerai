"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import { signOutFromForm } from "@/app/actions/auth";
import { sonoProgettista } from "@/app/actions/revisione";
import { vetrinaPubblica } from "@/lib/vetrina";

const itemsCompleti = [
  { href: "/", label: "Dashboard" },
  { href: "/anagrafiche", label: "Anagrafiche" },
  { href: "/provvigioni", label: "Provvigioni" },
  { href: "/polizze", label: "Polizze" },
  { href: "/lavorazione", label: "Lavorazione" },
  { href: "/libreria", label: "Libreria Prodotti / Fascicoli" },
  { href: "/clienti", label: "Clienti" },
  { href: "/sinistri", label: "Sinistri" },
  { href: "/statistiche", label: "Incassi" },
  { href: "/estratto-conto", label: "Estratto Conto" },
];

const items = vetrinaPubblica ? [{ href: "/anagrafiche", label: "Anagrafiche" }] : itemsCompleti;

export function AppShell({ children, wide = false }: { children: React.ReactNode; wide?: boolean }) {
  const pathname = usePathname();
  const [open, setOpen] = useState(false);
  const [progettista, setProgettista] = useState(false);
  const full = wide || pathname.startsWith("/provvigioni");

  useEffect(() => {
    sonoProgettista().then(setProgettista).catch(() => setProgettista(false));
  }, []);

  return (
    <div className="min-h-full bg-[#f3efe6] text-[#1c1915]">
      <aside className="fixed inset-y-0 left-0 z-30 hidden w-64 flex-col bg-[#14222e] text-[#f6f1e8] md:flex">
        <Brand />
        <Nav pathname={pathname} progettista={progettista} />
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
          <Nav
            pathname={pathname}
            progettista={progettista}
            onNavigate={() => setOpen(false)}
          />
        </div>
      ) : null}

      <div className="md:pl-64">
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
      {compact ? null : (
        <p className="mt-1 text-xs uppercase tracking-[0.18em] text-[#c4b6a4]">
          {vetrinaPubblica ? "Anagrafica RUI" : "Gestionale di agenzia"}
        </p>
      )}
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
  progettista,
  onNavigate,
}: {
  pathname: string;
  progettista: boolean;
  onNavigate?: () => void;
}) {
  const voci = progettista ? [...items, { href: "/revisione", label: "Revisioni" }] : items;
  return (
    <nav className="flex flex-1 flex-col gap-1 px-3 py-4" aria-label="Sezioni">
      {voci.map((item) => {
        const active = item.href === "/" ? pathname === "/" : pathname === item.href || pathname.startsWith(`${item.href}/`);
        return (
          <Link
            key={item.href}
            href={item.href}
            aria-current={active ? "page" : undefined}
            onClick={onNavigate}
            className={`rounded-xl px-3 py-2.5 text-sm font-medium transition-colors ${
              active
                ? "bg-white/12 text-white shadow-[inset_3px_0_0_#c45c26]"
                : "text-[#d7cec2] hover:bg-white/6 hover:text-white"
            }`}
          >
            {item.label}
          </Link>
        );
      })}
    </nav>
  );
}
