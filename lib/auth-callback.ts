import type { EmailOtpType } from "@supabase/supabase-js";
import { NextResponse } from "next/server";
import { createServerSupabase } from "@/lib/supabase-server";

export function redirectOnHost(request: Request, path: string) {
  const host = request.headers.get("x-forwarded-host") ?? request.headers.get("host") ?? new URL(request.url).host;
  const proto = request.headers.get("x-forwarded-proto") ?? "http";
  return NextResponse.redirect(`${proto}://${host}${path}`);
}

export async function exchangeAuthLink(url: URL) {
  const code = url.searchParams.get("code");
  const tokenHash = url.searchParams.get("token_hash");
  const type = url.searchParams.get("type");
  const supabase = await createServerSupabase();
  if (code) return supabase.auth.exchangeCodeForSession(code);
  if (tokenHash && type) {
    return supabase.auth.verifyOtp({
      token_hash: tokenHash,
      type: type as EmailOtpType,
    });
  }
  return { error: { message: "Link incompleto." } };
}
