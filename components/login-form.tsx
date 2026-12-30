"use client";

import { useRouter } from "next/navigation";
import { AuthLink } from "@/components/auth-link";
import { StudioAccess } from "@/components/studio-access";
import type { StudioState } from "@/lib/dashboard";

const loggedOut: StudioState = {
  signedIn: false,
  email: null,
  organizzazione: null,
};

export function LoginForm({ notice, error }: { notice?: string | null; error?: string | null }) {
  const router = useRouter();

  function onAuthenticated(message?: string, destinazione?: string) {
    if (message) sessionStorage.setItem("brokerai-agenzia", message);
    router.push(destinazione || "/anagrafiche");
    router.refresh();
  }

  return (
    <AuthLink
      fallback={
        <StudioAccess
          studio={loggedOut}
          onAuthenticated={onAuthenticated}
          notice={notice}
          initialError={error}
          aspetto="portale"
        />
      }
    />
  );
}
