import { spawn } from "node:child_process";
import { access, mkdtemp, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { extractText } from "unpdf";
import { addressFromPolicyText } from "@/lib/policy";

const OCR = [
  '$ErrorActionPreference = "Stop"',
  "Add-Type -AssemblyName System.Runtime.WindowsRuntime",
  "$null = [Windows.Storage.StorageFile, Windows.Storage, ContentType = WindowsRuntime]",
  "$null = [Windows.Graphics.Imaging.BitmapDecoder, Windows.Graphics.Imaging, ContentType = WindowsRuntime]",
  "$null = [Windows.Media.Ocr.OcrEngine, Windows.Media.Ocr, ContentType = WindowsRuntime]",
  "$asTaskGeneric = ([System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object {",
  '  $_.Name -eq "AsTask" -and $_.GetParameters().Count -eq 1 -and $_.GetParameters()[0].ParameterType.Name -eq "IAsyncOperation' +
    String.fromCharCode(96, 96) +
    '1"',
  "})[0]",
  "function Await($operation, $type) {",
  "  $task = $asTaskGeneric.MakeGenericMethod($type).Invoke($null, @($operation))",
  "  $task.Wait(-1) | Out-Null",
  "  $task.Result",
  "}",
  "$path = (Resolve-Path $args[0]).Path",
  "$file = Await ([Windows.Storage.StorageFile]::GetFileFromPathAsync($path)) ([Windows.Storage.StorageFile])",
  "$stream = Await ($file.OpenAsync([Windows.Storage.FileAccessMode]::Read)) ([Windows.Storage.Streams.IRandomAccessStream])",
  "$decoder = Await ([Windows.Graphics.Imaging.BitmapDecoder]::CreateAsync($stream)) ([Windows.Graphics.Imaging.BitmapDecoder])",
  "$bitmap = Await ($decoder.GetSoftwareBitmapAsync()) ([Windows.Graphics.Imaging.SoftwareBitmap])",
  "$engine = [Windows.Media.Ocr.OcrEngine]::TryCreateFromUserProfileLanguages()",
  "if (-not $engine) { exit 1 }",
  "$result = Await ($engine.RecognizeAsync($bitmap)) ([Windows.Media.Ocr.OcrResult])",
  "$result.Text",
].join("\n");

export async function addressFromStoredPdf(bytes: Uint8Array) {
  const fromText = addressFromPolicyText(await readText(bytes.slice()));
  if (fromText) return fromText;
  const letto = await ocrPrimaPagina(bytes.slice());
  return addressFromPolicyText(letto);
}

async function readText(bytes: Uint8Array) {
  try {
    const parsed = extractText(bytes, { mergePages: true }).then(
      (result) => result,
      () => null,
    );
    const result = await Promise.race([
      parsed,
      new Promise<null>((resolve) => setTimeout(() => resolve(null), 2500)),
    ]);
    if (!result) return "";
    const value = result.text;
    return (Array.isArray(value) ? value.join("\n") : String(value ?? "")).trim();
  } catch {
    return "";
  }
}

async function ocrPrimaPagina(bytes: Uint8Array) {
  const bin = await trovaPdfToPpm();
  if (!bin || process.platform !== "win32") {
    console.error("indirizzo scansione", bin ? "sistema non windows" : "pdftoppm assente");
    return "";
  }
  const dir = await mkdtemp(join(tmpdir(), "brokerai-ocr-"));
  try {
    const pdf = join(dir, "doc.pdf");
    await writeFile(pdf, bytes);
    const prefix = join(dir, "pagina");
    const ritaglio = await esegui(bin, ["-f", "1", "-l", "1", "-png", "-r", "200", "-W", "2000", "-H", "1100", pdf, prefix], 20000);
    if (!ritaglio) {
      await esegui(bin, ["-f", "1", "-l", "1", "-png", "-r", "140", pdf, prefix], 20000);
    }
    const png = (await readdir(dir)).find((name) => name.endsWith(".png"));
    if (!png) {
      console.error("indirizzo scansione", "nessuna immagine");
      return "";
    }
    const script = join(dir, "ocr.ps1");
    await writeFile(script, OCR, "utf8");
    const letto = await eseguiTesto("powershell.exe", ["-NoProfile", "-File", script, join(dir, png)], 20000);
    if (!letto.ok) {
      console.error("indirizzo scansione", letto.err.slice(0, 180));
      return "";
    }
    return letto.out;
  } catch (error) {
    console.error("indirizzo scansione", error instanceof Error ? error.message : "errore");
    return "";
  } finally {
    await rm(dir, { recursive: true, force: true }).catch(() => undefined);
  }
}

let pdfToPpm: string | null | undefined;

async function trovaPdfToPpm() {
  if (pdfToPpm) return pdfToPpm;
  const daWhere = ((await eseguiTesto("where.exe", ["pdftoppm"], 4000)).out || "").split(/\r?\n/).map((riga) => riga.trim()).filter(Boolean);
  const locale = process.env.LOCALAPPDATA
    ? join(process.env.LOCALAPPDATA, "Programs", "MiKTeX", "miktex", "bin", "x64", "pdftoppm.exe")
    : "";
  const candidati = [...daWhere, locale].filter(Boolean);
  for (const candidato of candidati) {
    if (await esiste(candidato)) {
      pdfToPpm = candidato;
      return pdfToPpm;
    }
  }
  pdfToPpm = null;
  return pdfToPpm;
}

async function esiste(path: string) {
  try {
    await access(path);
    return true;
  } catch {
    return false;
  }
}

function esegui(command: string, args: string[], ms: number) {
  return new Promise<boolean>((resolve) => {
    const child = spawn(command, args, { windowsHide: true });
    const timer = setTimeout(() => {
      child.kill();
      resolve(false);
    }, ms);
    child.on("error", () => {
      clearTimeout(timer);
      resolve(false);
    });
    child.on("exit", (code) => {
      clearTimeout(timer);
      resolve(code === 0);
    });
  });
}

function eseguiTesto(command: string, args: string[], ms: number) {
  return new Promise<{ ok: boolean; out: string; err: string }>((resolve) => {
    const child = spawn(command, args, { windowsHide: true });
    let out = "";
    let err = "";
    const timer = setTimeout(() => {
      child.kill();
      resolve({ ok: false, out, err: err || "tempo" });
    }, ms);
    child.stdout.on("data", (chunk) => {
      out += String(chunk);
    });
    child.stderr.on("data", (chunk) => {
      err += String(chunk);
    });
    child.on("error", (error) => {
      clearTimeout(timer);
      resolve({ ok: false, out, err: error.message });
    });
    child.on("exit", (code) => {
      clearTimeout(timer);
      resolve({ ok: code === 0, out, err });
    });
  });
}
