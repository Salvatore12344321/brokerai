"use server";

import { headers } from "next/headers";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { checkEmail } from "@/lib/email-address";
import { importaReteRui } from "@/app/actions/rui";
import { isDesignerIdentity, normalizeRui, registrationCompanies, verifyOwnerRui } from "@/lib/rui";
import { createServerSupabase } from "@/lib/supabase-server";

export type AuthResult = { ok: true; message?: string; destinazione?: string; progettista?: boolean } | { ok: false; error: string };

const registeredMessage = "Agenzia registrata con successo! RUI verificato.";
const alreadyRegistered = "Attenzione: questo numero RUI risulta già censito. Torna ad Accedi.";
const emailTaken = "Attenzione: questo indirizzo email è già in uso.";
const invalidRui =
  "Il RUI deve essere la lettera di sezione seguita dalle cifre, ad esempio A000123456. Per la prova usa 000000.";

export async function signInAgency(email: string, password: string): Promise<AuthResult> {
  const supabase = await createServerSupabase();
  const { error } = await supabase.auth.signInWithPassword({
    email: email.trim(),
    password,
  });
  if (error) return { ok: false, error: "Accesso non riuscito. Controlla email e password." };
  const accesso = await supabase.rpc("sono_progettista");
  if (accesso.data !== true) {
    const { data: claims } = await supabase.auth.getClaims();
    const userId = claims?.claims?.sub;
    const { data: profilo } = userId
      ? await supabase.from("profili_utenti").select("organizzazione_id").eq("id", userId).maybeSingle()
      : { data: null };
    if (!profilo?.organizzazione_id) {
      await supabase.auth.signOut();
      return {
        ok: false,
        error: "Questo accesso non è collegato a un'agenzia. Registrati di nuovo oppure entra con l'email dell'agenzia.",
      };
    }
  }
  revalidatePath("/", "layout");
  return { ok: true, destinazione: accesso.data === true ? "/revisione" : "/anagrafiche" };
}

export async function signInFromForm(formData: FormData) {
  const result = await signInAgency(String(formData.get("email") ?? ""), String(formData.get("password") ?? ""));
  if (!result.ok) redirect("/?errore=accesso");
  redirect(result.destinazione ?? "/anagrafiche");
}

export async function registerFromForm(formData: FormData) {
  const nome = String(formData.get("nome") ?? "");
  const cognome = String(formData.get("cognome") ?? "");
  const rui = String(formData.get("rui") ?? "");
  const email = String(formData.get("email") ?? "");
  const password = String(formData.get("password") ?? "");
  if (isDesignerIdentity(nome, cognome)) {
    const result = await registerAgency({ ragioneSociale: "BrokerAI", nome, cognome, rui, email, password });
    if (!result.ok) redirect(`/registra?errore=${registrationErrorCode(result.error)}`);
    redirect(result.destinazione ?? "/revisione");
  }
  const scelta = String(formData.get("ragioneSociale") ?? "").trim();
  const normalized = normalizeRui(rui);
  let ragioneSociale = "";
  if (normalized) {
    try {
      const societa = await registrationCompanies(normalized, nome, cognome);
      if (!societa) redirect("/registra?errore=rui");
      ragioneSociale = societa.length === 1 ? societa[0] : societa.find((nomeSocieta) => nomeSocieta === scelta) ?? "";
      if (!ragioneSociale) redirect("/registra?errore=scelta");
    } catch {
      redirect("/registra?errore=registro");
    }
  }

  const result = await registerAgency({ ragioneSociale, nome, cognome, rui, email, password });
  if (!result.ok) redirect(`/registra?errore=${registrationErrorCode(result.error)}`);
  redirect(result.destinazione ?? "/anagrafiche");
}

function registrationErrorCode(message: string) {
  const text = message.toLowerCase();
  if (text.includes("già censito") || text.includes("già registrato")) return "censito";
  if (text.includes("già in uso")) return "gia";
  if (text.includes("nome e cognome")) return "nome";
  if (text.includes("ragione") || text.includes("nome dell'agenzia")) return "agenzia";
  if (text.includes("non esiste")) return "casella";
  if (text.includes("non è valido")) return "email";
  if (text.includes("verificare l'indirizzo")) return "verifica";
  if (text.includes("email")) return "email";
  if (text.includes("6 caratteri")) return "password";
  if (text.includes("conferma")) return "conferma";
  if (text.includes("raggiungibile")) return "registro";
  if (text.includes("rui") || text.includes("corrispondenza")) return "rui";
  return "altro";
}

export async function sendPasswordReset(formData: FormData) {
  const email = String(formData.get("email") ?? "").trim();
  if (!email.includes("@")) redirect("/recupero?errore=email");
  const supabase = await createServerSupabase();
  const { error } = await supabase.auth.resetPasswordForEmail(email, {
    redirectTo: `${await appOrigin()}/auth/recupero`,
  });
  if (error) {
    const message = error.message.toLowerCase();
    if (message.includes("rate")) redirect("/recupero?errore=attendi");
    if (message.includes("redirect")) redirect("/recupero?errore=indirizzo");
    redirect("/recupero?errore=invio");
  }
  redirect("/?inviata=1");
}

export async function setNewPassword(formData: FormData) {
  const password = String(formData.get("password") ?? "");
  if (password.length < 6) redirect("/auth/password?errore=corta");
  const supabase = await createServerSupabase();
  const { error } = await supabase.auth.updateUser({ password });
  if (error) redirect("/auth/password?errore=sessione");
  revalidatePath("/", "layout");
  redirect("/anagrafiche");
}

export async function signOutAgency(): Promise<void> {
  const supabase = await createServerSupabase();
  await supabase.auth.signOut();
  revalidatePath("/", "layout");
}

export async function signOutFromForm() {
  await signOutAgency();
  redirect("/");
}

export async function verifyRuiStep(input: { nome: string; cognome: string; rui: string }): Promise<AuthResult> {
  const nome = input.nome.trim();
  const cognome = input.cognome.trim();
  if (!nome || !cognome) return { ok: false, error: "Indica nome e cognome." };
  if (isDesignerIdentity(nome, cognome)) return { ok: true, progettista: true };
  const rui = normalizeRui(input.rui);
  if (!rui) return { ok: false, error: invalidRui };
  return verifyOwnerRui(rui, nome, cognome);
}

async function openDesigner(email: string, password: string, nome: string, cognome: string): Promise<AuthResult> {
  const mail = email.trim();
  if (!mail || !password) return { ok: false, error: "Indica email e password." };
  const emailProblem = await checkEmail(mail);
  if (emailProblem === "valida") return { ok: false, error: "Attenzione: l'indirizzo email non è valido." };
  if (emailProblem === "inesistente") return { ok: false, error: "Attenzione: questo indirizzo email non esiste." };
  if (emailProblem === "verifica") return { ok: false, error: "Attenzione: non riesco a verificare l'indirizzo email. Riprova." };
  if (password.length < 6) return { ok: false, error: "Attenzione: la password deve contenere almeno 6 caratteri." };

  const supabase = await createServerSupabase();
  const { data: claims } = await supabase.auth.getClaims();
  if (!claims?.claims?.sub) {
    const signup = await supabase.auth.signUp({
      email: mail,
      password,
      options: { emailRedirectTo: `${await appOrigin()}/auth/confirm` },
    });
    if (signup.data.user && signup.data.user.identities?.length === 0) {
      return { ok: false, error: emailTaken };
    }
    if (signup.error) {
      const message = signup.error.message.toLowerCase();
      if (message.includes("already") || message.includes("registered") || message.includes("exists")) {
        return { ok: false, error: emailTaken };
      }
      return { ok: false, error: signup.error.message };
    }
    if (!signup.data.session) {
      const signedIn = await supabase.auth.signInWithPassword({ email: mail, password });
      if (signedIn.error || !signedIn.data.session) {
        return {
          ok: false,
          error:
            "Account creato, ma Supabase chiede la conferma email prima dell'accesso. Disattiva la conferma email del progetto, oppure conferma il messaggio e poi entra.",
        };
      }
    }
  }

  const named = await supabase.rpc("attiva_progettista", { p_nome: nome, p_cognome: cognome });
  if (named.error) {
    if (/attiva_progettista|schema cache/i.test(named.error.message)) {
      return { ok: false, error: "Esegui supabase_migration_v13_progettista_accesso.sql nel SQL Editor." };
    }
    return { ok: false, error: named.error.message };
  }
  revalidatePath("/", "layout");
  return { ok: true, message: "Accesso progettista attivo.", destinazione: "/revisione" };
}

export async function registerAgency(input: {
  ragioneSociale: string;
  nome: string;
  cognome: string;
  rui: string;
  email?: string;
  password?: string;
}): Promise<AuthResult> {
  const nome = input.nome.trim();
  const cognome = input.cognome.trim();
  if (isDesignerIdentity(nome, cognome)) return openDesigner(input.email ?? "", input.password ?? "", nome, cognome);

  const ragioneSociale = input.ragioneSociale.trim();
  const rui = normalizeRui(input.rui);

  if (ragioneSociale.length < 2) return { ok: false, error: "Indica il nome dell'agenzia o la ragione sociale." };
  if (!nome || !cognome) return { ok: false, error: "Indica nome e cognome." };
  if (!rui) return { ok: false, error: invalidRui };

  const verified = await verifyOwnerRui(rui, nome, cognome);
  if (!verified.ok) return verified;

  const supabase = await createServerSupabase();
  if (await ruiAlreadyRegistered(supabase, rui)) return { ok: false, error: alreadyRegistered };

  const { data: claims } = await supabase.auth.getClaims();
  let startedHere = false;
  if (!claims?.claims?.sub) {
    const email = input.email?.trim() ?? "";
    const password = input.password ?? "";
    if (!email || !password) return { ok: false, error: "Indica email e password." };
    const emailProblem = await checkEmail(email);
    if (emailProblem === "valida") return { ok: false, error: "Attenzione: l'indirizzo email non è valido." };
    if (emailProblem === "inesistente") return { ok: false, error: "Attenzione: questo indirizzo email non esiste." };
    if (emailProblem === "verifica") return { ok: false, error: "Attenzione: non riesco a verificare l'indirizzo email. Riprova." };
    if (password.length < 6) return { ok: false, error: "Attenzione: la password deve contenere almeno 6 caratteri." };

    const signup = await supabase.auth.signUp({
      email,
      password,
      options: { emailRedirectTo: `${await appOrigin()}/auth/confirm` },
    });
    if (signup.data.user && signup.data.user.identities?.length === 0) {
      return { ok: false, error: emailTaken };
    }
    if (signup.error) {
      const message = signup.error.message.toLowerCase();
      if (message.includes("already") || message.includes("registered") || message.includes("exists")) {
        return { ok: false, error: emailTaken };
      }
      return { ok: false, error: signup.error.message };
    }
    startedHere = true;
    if (!signup.data.session) {
      const signedIn = await supabase.auth.signInWithPassword({ email, password });
      if (signedIn.error || !signedIn.data.session) {
        return {
          ok: false,
          error:
            "Account creato, ma Supabase chiede la conferma email prima dell'accesso. Disattiva la conferma email del progetto, oppure conferma il messaggio e poi entra.",
        };
      }
    }
  }

  const created = await supabase.rpc("crea_organizzazione", {
    p_nome: ragioneSociale,
    p_rui: rui,
    p_nome_titolare: nome,
    p_cognome_titolare: cognome,
  });
  if (created.error) {
    const message = created.error.message ?? "";
    const duplicate =
      message.includes("già registrato") || message.includes("già associato") || created.error.code === "23505";
    if (startedHere || duplicate) await supabase.auth.signOut();
    if (duplicate) return { ok: false, error: alreadyRegistered };
    return { ok: false, error: message };
  }

  const rete = await importaReteRui(supabase);
  revalidatePath("/", "layout");
  revalidatePath("/anagrafiche");
  if (!rete.ok) {
    return { ok: true, message: registeredMessage, destinazione: `/anagrafiche?avviso=${codiceAvvisoRete(rete.error)}` };
  }
  return {
    ok: true,
    message: registeredMessage,
    destinazione: `/anagrafiche?importati=${rete.imported ?? 0}`,
  };
}

function codiceAvvisoRete(error: string) {
  if (error.includes("raggiungibile")) return "registro";
  if (error.includes("corrispondenza")) return "nessuna";
  if (error.includes("supabase_migration")) return "schema";
  return "altro";
}

async function appOrigin() {
  const requestHeaders = await headers();
  const host = requestHeaders.get("x-forwarded-host") ?? requestHeaders.get("host");
  const proto = requestHeaders.get("x-forwarded-proto") ?? "http";
  return host ? `${proto}://${host}` : "http://127.0.0.1:3001";
}

async function ruiAlreadyRegistered(
  supabase: Awaited<ReturnType<typeof createServerSupabase>>,
  rui: string,
) {
  if (rui === "000000") return false;
  const { data, error } = await supabase.rpc("rui_gia_registrato", { p_rui: rui });
  if (error) return false;
  return data === true;
}
