import { Suspense, type ReactNode } from "react";
import { io } from "next/cache";
import { AppShell } from "@/components/app-shell";
import { AuthGate, AuthGateSkeleton } from "@/components/auth-gate";
import { createServerSupabase } from "@/lib/supabase-server";

export function ProtectedPage({ children }: { children: ReactNode }) {
  return (
    <Suspense fallback={<AuthGateSkeleton />}>
      <ProtectedGate>{children}</ProtectedGate>
    </Suspense>
  );
}

async function ProtectedGate({ children }: { children: ReactNode }) {
  await io();
  const supabase = await createServerSupabase();
  const { data } = await supabase.auth.getClaims();
  if (!data?.claims?.sub) return <AuthGate />;
  return <AppShell>{children}</AppShell>;
}
