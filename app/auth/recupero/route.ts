import { exchangeAuthLink, redirectOnHost } from "@/lib/auth-callback";

export async function GET(request: Request) {
  const exchanged = await exchangeAuthLink(new URL(request.url));
  return redirectOnHost(request, exchanged.error ? "/?errore=link" : "/auth/password");
}
