import { resolve4, resolve6, resolveMx } from "node:dns/promises";

const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/i;

const mailProviders = [
  "gmail.com",
  "googlemail.com",
  "outlook.com",
  "hotmail.com",
  "hotmail.it",
  "live.com",
  "live.it",
  "yahoo.com",
  "yahoo.it",
  "icloud.com",
  "me.com",
  "libero.it",
  "virgilio.it",
  "alice.it",
  "tin.it",
  "tiscali.it",
];

const typoExchanges = ["mailerhost.net"];

export type EmailProblem = "valida" | "inesistente" | "verifica";

export function emailFormatOk(value: string) {
  const email = value.trim();
  if (email.length > 254 || !emailPattern.test(email)) return false;
  const [local, domain] = email.split("@");
  return Boolean(local && domain && local.length <= 64 && !domain.includes(".."));
}

export function isMistypedMailDomain(domain: string) {
  const host = domain.toLowerCase().replace(/\.$/, "");
  if (mailProviders.includes(host)) return false;
  return mailProviders.some((provider) => {
    const suffix = provider.slice(provider.lastIndexOf("."));
    if (!host.endsWith(suffix) || Math.abs(host.length - provider.length) > 1) return false;
    return editDistance(host, provider) === 1;
  });
}

export async function checkEmail(value: string): Promise<EmailProblem | null> {
  if (!emailFormatOk(value)) return "valida";
  const domain = value.trim().split("@")[1]?.toLowerCase().replace(/\.$/, "") ?? "";
  if (!domain || isMistypedMailDomain(domain)) return "valida";
  try {
    return await domainProblem(domain);
  } catch {
    return "verifica";
  }
}

async function domainProblem(domain: string): Promise<EmailProblem | null> {
  try {
    const records = await withTimeout(resolveMx(domain));
    const exchanges = records.map((record) => record.exchange.toLowerCase().replace(/\.$/, "")).filter(Boolean);
    if (exchanges.some((exchange) => typoExchanges.some((host) => exchange === host || exchange.endsWith(`.${host}`)))) {
      return "valida";
    }
    if (exchanges.length > 0) return null;
  } catch (error) {
    const code = dnsCode(error);
    if (code === "ENOTFOUND") return "inesistente";
    if (code !== "ENODATA") throw error;
  }
  try {
    await withTimeout(resolve4(domain));
    return null;
  } catch (error) {
    const code = dnsCode(error);
    if (code !== "ENOTFOUND" && code !== "ENODATA") throw error;
  }
  try {
    await withTimeout(resolve6(domain));
    return null;
  } catch (error) {
    const code = dnsCode(error);
    if (code === "ENOTFOUND" || code === "ENODATA") return "inesistente";
    throw error;
  }
}

function withTimeout<T>(promise: Promise<T>, ms = 8000) {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(Object.assign(new Error("timeout"), { code: "ETIMEOUT" })), ms);
    promise.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (error: unknown) => {
        clearTimeout(timer);
        reject(error);
      },
    );
  });
}

function editDistance(left: string, right: string) {
  const rows = left.length + 1;
  const cols = right.length + 1;
  const matrix = Array.from({ length: rows }, () => Array<number>(cols).fill(0));
  for (let i = 0; i < rows; i += 1) matrix[i][0] = i;
  for (let j = 0; j < cols; j += 1) matrix[0][j] = j;
  for (let i = 1; i < rows; i += 1) {
    for (let j = 1; j < cols; j += 1) {
      const cost = left[i - 1] === right[j - 1] ? 0 : 1;
      matrix[i][j] = Math.min(matrix[i - 1][j] + 1, matrix[i][j - 1] + 1, matrix[i - 1][j - 1] + cost);
      if (i > 1 && j > 1 && left[i - 1] === right[j - 2] && left[i - 2] === right[j - 1]) {
        matrix[i][j] = Math.min(matrix[i][j], matrix[i - 2][j - 2] + 1);
      }
    }
  }
  return matrix[left.length][right.length];
}

function dnsCode(error: unknown) {
  return error && typeof error === "object" && "code" in error ? String(error.code) : "";
}
