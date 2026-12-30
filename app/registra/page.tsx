import Script from "next/script";
import { registerFromForm } from "@/app/actions/auth";
import { AccessFrame } from "@/components/access-frame";
import { CampoPassword } from "@/components/campo-password";

export default function RegistraPage() {
  return (
    <>
    <style>{`
      .attesa-rui { position: fixed; inset: 0; z-index: 80; display: flex; align-items: center; justify-content: center; background: rgba(243, 239, 230, 0.94); }
      .attesa-rui-card { width: min(440px, calc(100% - 32px)); border-radius: 28px; background: #fff; padding: 36px 28px; text-align: center; box-shadow: 0 24px 60px rgba(20, 34, 46, 0.08); }
      .attesa-rui-anello { width: 56px; height: 56px; margin: 0 auto 18px; border-radius: 50%; border: 3px solid #f3e6dc; border-top-color: #c45c26; animation: attesa-rui-giro 0.85s linear infinite; }
      .attesa-rui-titolo { margin: 0; font-family: Georgia, "Times New Roman", serif; font-size: 30px; line-height: 1.25; color: #14222e; }
      .attesa-rui-nota { margin: 12px 0 0; color: #5e584f; font-size: 15px; }
      @keyframes attesa-rui-giro { to { transform: rotate(360deg); } }
      .rui-avviso { display: flex; align-items: flex-start; gap: 12px; margin: 0; border-radius: 16px; border: 1px solid rgba(159, 29, 29, 0.18); background: #fdf3f1; padding: 14px 16px; color: #8a1f1f; }
      .rui-avviso-icona { flex: 0 0 auto; width: 22px; height: 22px; margin-top: 1px; color: #c45c26; }
      .rui-avviso-testo { margin: 0; font-size: 14px; font-weight: 600; line-height: 1.45; }
      .rui-avviso-testo strong { display: block; margin-bottom: 2px; font-family: Georgia, "Times New Roman", serif; font-size: 16px; font-weight: 700; color: #14222e; }
    `}</style>
    <AccessFrame title="Registra una nuova agenzia">
      <form action={registerFromForm} autoComplete="off" noValidate className="mt-6 flex flex-col gap-3">
        <TextField label="Nome" name="nome" autoComplete="off" />
        <TextField label="Cognome" name="cognome" autoComplete="off" />
        <TextField label="Numero Iscrizione RUI" name="rui" autoComplete="off" maxLength={10} placeholder="es. A000123456" />
        <div className="text-sm font-medium text-[#14222e]">
          Nome Agenzia / Ragione Sociale
          <div
            id="ragione-cella"
            aria-disabled="true"
            className="pointer-events-none mt-1 flex min-h-10 w-full select-none items-center rounded-xl border border-[#c45c26]/35 bg-[#f8efe6] px-3 py-2 font-serif text-base leading-6 text-[#9a4e22]"
          />
          <div id="ragione-scelta" className="mt-4 flex flex-col gap-4 empty:mt-0" />
          <input type="hidden" name="ragioneSociale" />
        </div>
        <p id="ragione-stato" className="text-sm text-[#5e584f] empty:hidden" role="status" />
        <TextField label="Email" name="email" type="email" autoComplete="off" disabled />
        <div className="text-sm font-medium text-[#14222e]">
          <label htmlFor="registra-password">Password</label>
          <CampoPassword id="registra-password" name="password" autoComplete="off" disabled className="bg-[#f3eee4] text-[#8a7b6c]" />
        </div>
        <p id="registra-errore" className="empty:hidden rounded-2xl bg-[#fdecec] px-4 py-3 text-sm font-medium text-[#9f1d1d]" role="alert" />
        <button
          type="submit"
          className="mt-2 rounded-full bg-[#14222e] px-4 py-3 text-sm font-semibold tracking-wide text-white"
        >
          Attiva Agenzia e Accedi
        </button>
        <a href="/" className="text-sm font-medium text-[#c45c26] underline-offset-2 hover:underline">
          Torna all&apos;accesso
        </a>
        <Script id="registra-ragione" strategy="afterInteractive">{`
              (function () {
                var campoAgenzia = document.querySelector('input[name="ragioneSociale"]');
                var form = campoAgenzia && campoAgenzia.form;
                if (!form || form.dataset.ragioneBound) return;
                form.dataset.ragioneBound = "1";
                var nome = form.querySelector('[name="nome"]');
                var cognome = form.querySelector('[name="cognome"]');
                var rui = form.querySelector('[name="rui"]');
                var email = form.querySelector('[name="email"]');
                var password = form.querySelector('[name="password"]');
                var agenzia = form.querySelector('[name="ragioneSociale"]');
                var cella = document.getElementById("ragione-cella");
                var scelta = document.getElementById("ragione-scelta");
                var stato = document.getElementById("ragione-stato");
                var avviso = document.getElementById("registra-errore");
                var messaggi = {
                  gia: "Attenzione: questo indirizzo email è già in uso.",
                  censito: "Attenzione: questo numero RUI risulta già censito. Torna ad Accedi.",
                  nome: "Indica nome e cognome.",
                  agenzia: "Indica il nome dell'agenzia o la ragione sociale.",
                  email: "Attenzione: l'indirizzo email non è valido.",
                  casella: "Attenzione: questo indirizzo email non esiste.",
                  verifica: "Attenzione: non riesco a verificare l'indirizzo email. Riprova.",
                  password: "Attenzione: la password deve contenere almeno 6 caratteri.",
                  conferma: "Account creato. Apri l'email, clicca il link di conferma, poi entra da Accedi.",
                  registro: "Il registro RUI non è raggiungibile in questo momento. Riprova tra poco.",
                  rui: "Nome, cognome e numero RUI non coincidono con il registro. Controlla i dati.",
                  scelta: "Scegli la società da utilizzare.",
                  altro: "La registrazione non è riuscita. Controlla i dati e riprova."
                };
                var codiceErrore = new URLSearchParams(location.search).get("errore");
                if (avviso && codiceErrore && messaggi[codiceErrore]) avviso.textContent = messaggi[codiceErrore];
                if (!nome || !cognome || !rui || !agenzia || !cella || !scelta) return;
                var timer = 0;
                var ticket = 0;
                var firma = "";
                var inCorso = "";
                var tentativoFallito = codiceErrore === "rui";
                var memoria = { nome: "", cognome: "", rui: "", email: "", password: "", names: [], scelta: "", scritto: 0 };
                function codice() { return rui.value.trim().toUpperCase().replace(/\\s+/g, ""); }
                function chiaveAttuale() { return nome.value.trim() + "|" + cognome.value.trim() + "|" + codice(); }
                function progettista() {
                  return nome.value.trim().toLocaleLowerCase("it-IT") === "progettista" && cognome.value.trim().toLocaleLowerCase("it-IT") === "brokerai";
                }
                /** RUI standard: lettera A–E + 9 cifre (es. A000123456), oppure 000000 di prova. */
                function ruiCompleto() {
                  var c = codice();
                  return c === "000000" || /^[A-E]\\d{9}$/.test(c);
                }
                function pronto() {
                  if (progettista()) return true;
                  return Boolean(nome.value.trim() && cognome.value.trim() && ruiCompleto());
                }
                var messaggioIncongruente = "Attenzione! Dati non congruenti col RUI";
                function triangoloAvviso() {
                  return '<svg class="rui-avviso-icona" viewBox="0 0 24 24" aria-hidden="true" fill="none"><path d="M12 3.2 22 20.5H2L12 3.2Z" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round"/><path d="M12 9.2v5.2" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/><circle cx="12" cy="17.2" r="1.05" fill="currentColor"/></svg>';
                }
                function scriviStato(testo) {
                  if (!stato) return;
                  var errore = testo === "Dati non congruenti" || testo === messaggioIncongruente;
                  stato.style.color = "";
                  if (errore) {
                    stato.setAttribute("role", "alert");
                    stato.className = "rui-avviso empty:hidden";
                    stato.innerHTML =
                      triangoloAvviso() +
                      '<p class="rui-avviso-testo"><strong>Attenzione!</strong> Dati non congruenti col RUI.</p>';
                  } else if (testo) {
                    stato.setAttribute("role", "status");
                    stato.className = "text-sm text-[#5e584f] empty:hidden";
                    stato.textContent = testo;
                  } else {
                    stato.setAttribute("role", "status");
                    stato.className = "text-sm text-[#5e584f] empty:hidden";
                    stato.textContent = "";
                    stato.innerHTML = "";
                  }
                }
                function mostraAttesa() {
                  var layer = document.getElementById("attesa-rui");
                  if (!layer) {
                    layer = document.createElement("div");
                    layer.id = "attesa-rui";
                    layer.setAttribute("role", "status");
                    layer.setAttribute("aria-live", "polite");
                    layer.innerHTML = '<div class="attesa-rui-card"><div class="attesa-rui-anello" aria-hidden="true"></div><p class="attesa-rui-titolo">Attendi: stiamo recuperando i dati dal RUI</p><p class="attesa-rui-nota">Non chiudere la pagina, può richiedere qualche secondo.</p></div>';
                    document.body.appendChild(layer);
                  }
                  layer.className = "attesa-rui";
                }
                function chiudiAttesa() {
                  var layer = document.getElementById("attesa-rui");
                  if (layer) layer.remove();
                }
                function persisti() {
                  memoria.nome = nome.value;
                  memoria.cognome = cognome.value;
                  memoria.rui = rui.value;
                  memoria.email = email ? email.value : "";
                  memoria.password = password ? password.value : "";
                  memoria.scelta = agenzia.value;
                  memoria.scritto = Date.now();
                  try { sessionStorage.setItem("brokerai-registra", JSON.stringify(memoria)); } catch (e) {}
                }
                function accessoAbilitato() {
                  return Boolean(firma) || progettista();
                }
                function sincronizzaAccesso() {
                  var ok = accessoAbilitato();
                  var mostraPassword = form.querySelector("[data-mostra-password]");
                  if (mostraPassword) mostraPassword.disabled = !ok;
                  [email, password].forEach(function (campo) {
                    if (!campo) return;
                    campo.disabled = !ok;
                    campo.readOnly = !ok;
                    if (!ok) {
                      campo.value = "";
                      campo.classList.add("bg-[#f3eee4]", "text-[#8a7b6c]");
                    } else {
                      campo.classList.remove("bg-[#f3eee4]", "text-[#8a7b6c]");
                    }
                  });
                  if (!ok) {
                    memoria.email = "";
                    memoria.password = "";
                  }
                }
                function svuota() {
                  agenzia.value = "";
                  cella.textContent = "";
                  scelta.textContent = "";
                  memoria.names = [];
                  memoria.scelta = "";
                  firma = "";
                  sincronizzaAccesso();
                }
                function scriviCella(testo) { cella.textContent = testo || ""; }
                function mostra(names, selected) {
                  cella.textContent = "";
                  scelta.textContent = "";
                  agenzia.value = "";
                  memoria.names = names.slice();
                  if (names.length === 1) {
                    scriviCella(names[0]);
                    agenzia.value = names[0];
                    memoria.scelta = names[0];
                    return;
                  }
                  var corrente = names.indexOf(selected) >= 0 ? selected : "";
                  scriviCella(corrente);
                  agenzia.value = corrente;
                  memoria.scelta = corrente;
                  var invito = document.createElement("p");
                  invito.textContent = "Seleziona una società";
                  invito.className = "text-sm font-medium text-[#14222e]";
                  scelta.appendChild(invito);
                  names.forEach(function (name) {
                    var riga = document.createElement("label");
                    riga.className = "flex cursor-pointer items-start gap-3 font-serif text-sm leading-6 text-[#9a4e22]";
                    var radio = document.createElement("input");
                    radio.type = "radio";
                    radio.name = "sceltaSocieta";
                    radio.className = "mt-1 accent-[#9a4e22]";
                    radio.checked = name === corrente;
                    radio.addEventListener("change", function () {
                      scriviCella(name);
                      agenzia.value = name;
                      memoria.scelta = name;
                      persisti();
                    });
                    var testo = document.createElement("span");
                    testo.textContent = name;
                    riga.appendChild(radio);
                    riga.appendChild(testo);
                    scelta.appendChild(riga);
                  });
                }
                function preparaCampi() {
                  [nome, cognome, rui, email, password].forEach(function (campo) {
                    if (!campo || campo.dataset.sblocco) return;
                    campo.dataset.sblocco = "1";
                    campo.readOnly = true;
                    function sblocca() { campo.readOnly = false; }
                    campo.addEventListener("mousedown", sblocca);
                    campo.addEventListener("focus", sblocca);
                  });
                }
                function leggiBozza() {
                  try {
                    var data = JSON.parse(sessionStorage.getItem("brokerai-registra") || "null");
                    if (!data || !data.scritto || Date.now() - data.scritto > 10 * 60 * 1000) return null;
                    if (!data.nome && !data.cognome && !data.rui && !data.email && !data.password) return null;
                    return data;
                  } catch (e) { return null; }
                }
                if (!window.__brokeraiRegistraInit) {
                  window.__brokeraiRegistraInit = 1;
                  var nav = performance.getEntriesByType("navigation")[0];
                  var arrivo = nav && nav.type === "navigate" && document.referrer.indexOf(location.host) >= 0 && document.referrer.indexOf("/registra") < 0;
                  if (arrivo) {
                    try { sessionStorage.removeItem("brokerai-registra"); } catch (e) {}
                  }
                }
                preparaCampi();
                sincronizzaAccesso();
                var bozza = leggiBozza();
                if (bozza) {
                  memoria = bozza;
                  if (bozza.nome) nome.value = bozza.nome;
                  if (bozza.cognome) cognome.value = bozza.cognome;
                  if (bozza.rui) rui.value = bozza.rui;
                  if (Array.isArray(bozza.names) && bozza.names.length) {
                    mostra(bozza.names, bozza.scelta || "");
                    firma = chiaveAttuale();
                    scriviStato("Ricerca completata");
                    sincronizzaAccesso();
                    if (email && bozza.email) email.value = bozza.email;
                    if (password && bozza.password) password.value = bozza.password;
                  } else {
                    sincronizzaAccesso();
                  }
                }
                var torna = form.querySelector('a[href="/"]');
                if (torna) torna.addEventListener("click", function () {
                  try { sessionStorage.removeItem("brokerai-registra"); } catch (e) {}
                });
                function vuotoNonVoluto(event) {
                  var campo = event.target;
                  if (!campo || campo.value) return false;
                  var tenuto = campo.name === "nome" ? memoria.nome : campo.name === "cognome" ? memoria.cognome : memoria.rui;
                  if (!tenuto) return false;
                  return String(event.inputType || "").indexOf("delete") !== 0;
                }
                async function compila() {
                  var mine = ++ticket;
                  var chiave = chiaveAttuale();
                  if (!pronto()) {
                    chiudiAttesa();
                    if (firma || agenzia.value || cella.textContent) {
                      inCorso = "";
                      svuota();
                      scriviStato("");
                      persisti();
                    } else {
                      sincronizzaAccesso();
                    }
                    return;
                  }
                  if (progettista()) {
                    chiudiAttesa();
                    firma = chiave;
                    inCorso = "";
                    if (!agenzia.value) {
                      mostra(["Agenzia Prova BrokerAI"], "Agenzia Prova BrokerAI");
                    }
                    scriviStato("Identità di prova riconosciuta");
                    sincronizzaAccesso();
                    persisti();
                    return;
                  }
                  if (chiave === firma || chiave === inCorso) return;
                  inCorso = chiave;
                  scriviStato("Attendi, stiamo recuperando i dati dal RUI…");
                  mostraAttesa();
                  persisti();
                  try {
                    var response = await fetch("/api/rui-lookup?rui=" + encodeURIComponent(codice()) + "&nome=" + encodeURIComponent(nome.value.trim()) + "&cognome=" + encodeURIComponent(cognome.value.trim()));
                    if (mine !== ticket) return;
                    chiudiAttesa();
                    if (!response.ok) {
                      inCorso = "";
                      tentativoFallito = true;
                      svuota();
                      scriviStato("Dati non congruenti");
                      persisti();
                      return;
                    }
                    var profile = await response.json();
                    if (mine !== ticket) return;
                    var names = Array.isArray(profile.societa) ? profile.societa.filter(Boolean) : [];
                    if (!names.length) {
                      inCorso = "";
                      tentativoFallito = true;
                      svuota();
                      scriviStato("Dati non congruenti");
                      persisti();
                      return;
                    }
                    firma = chiave;
                    inCorso = "";
                    tentativoFallito = false;
                    mostra(names, memoria.scelta);
                    scriviStato("Ricerca completata");
                    sincronizzaAccesso();
                    persisti();
                  } catch (e) {
                    if (mine !== ticket) return;
                    chiudiAttesa();
                    inCorso = "";
                    if (chiave !== firma) {
                      tentativoFallito = true;
                      svuota();
                      scriviStato("Dati non congruenti");
                      persisti();
                    }
                  }
                }
                function azzeraRuiDopoFallimento() {
                  window.clearTimeout(timer);
                  ticket += 1;
                  inCorso = "";
                  firma = "";
                  rui.value = "";
                  memoria.rui = "";
                  chiudiAttesa();
                  svuota();
                  scriviStato("");
                  persisti();
                }
                function suDato(event) {
                  if (vuotoNonVoluto(event)) {
                    if (event.target === nome) nome.value = memoria.nome;
                    if (event.target === cognome) cognome.value = memoria.cognome;
                    if (event.target === rui) rui.value = memoria.rui;
                    return;
                  }
                  if (event.target === rui) {
                    rui.value = codice();
                  }
                  // Dopo un fallimento: su nome/cognome azzera il RUI, così puoi correggere senza far ripartire la ricerca.
                  if (tentativoFallito && (event.target === nome || event.target === cognome) && !progettista()) {
                    azzeraRuiDopoFallimento();
                    persisti();
                    return;
                  }
                  persisti();
                  window.clearTimeout(timer);
                  // La mascherina parte solo a RUI completo (lettera + 9 cifre), non durante la digitazione.
                  if (event.target === rui && !ruiCompleto() && !progettista()) {
                    chiudiAttesa();
                    if (firma || agenzia.value || cella.textContent) {
                      inCorso = "";
                      svuota();
                      scriviStato("");
                      persisti();
                    }
                    return;
                  }
                  if ((event.target === nome || event.target === cognome) && !ruiCompleto() && !progettista()) {
                    return;
                  }
                  if (pronto() && chiaveAttuale() !== firma && chiaveAttuale() !== inCorso) {
                    scriviStato("Attendi, stiamo recuperando i dati dal RUI…");
                    mostraAttesa();
                  }
                  timer = window.setTimeout(compila, event.target === rui ? 150 : 400);
                }
                function suAccesso(event) {
                  if (!event.target.value && event.target === email && memoria.email && String(event.inputType || "").indexOf("delete") !== 0) {
                    email.value = memoria.email;
                    return;
                  }
                  if (!event.target.value && event.target === password && memoria.password && String(event.inputType || "").indexOf("delete") !== 0) {
                    password.value = memoria.password;
                    return;
                  }
                  persisti();
                }
                function avvisa(testo) {
                  if (avviso) avviso.textContent = testo;
                }
                function emailValida(valore) {
                  var testo = String(valore || "").trim();
                  return testo.length <= 254 && /^[^\\s@]+@[^\\s@]+\\.[^\\s@]{2,}$/.test(testo);
                }
                function messaggioEmail(reason) {
                  if (reason === "valida") return "Attenzione: l'indirizzo email non è valido.";
                  if (reason === "verifica") return "Attenzione: non riesco a verificare l'indirizzo email. Riprova.";
                  return "Attenzione: questo indirizzo email non esiste.";
                }
                var controlloEmail = false;
                document.addEventListener("submit", function (event) {
                  if (event.target !== form) return;
                  event.preventDefault();
                  event.stopImmediatePropagation();
                  if (controlloEmail) return;
                  var accessoProgettista = nome.value.trim().toLocaleLowerCase("it-IT") === "progettista" && cognome.value.trim().toLocaleLowerCase("it-IT") === "brokerai";
                  var campi = [nome.value, cognome.value, accessoProgettista ? "ok" : rui.value, agenzia.value, email ? email.value : "", password ? password.value : ""];
                  if (campi.some(function (valore) { return !String(valore || "").trim(); })) {
                    avvisa("Attenzione: compila tutti i campi, compresa la ragione sociale.");
                    return;
                  }
                  if (!emailValida(email.value)) {
                    avvisa("Attenzione: l'indirizzo email non è valido.");
                    return;
                  }
                  controlloEmail = true;
                  avvisa("Attenzione: sto verificando l'indirizzo email.");
                  var controller = new AbortController();
                  var limite = window.setTimeout(function () { controller.abort(); }, 8000);
                  fetch("/api/email-check", {
                    method: "POST",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({ email: email.value.trim() }),
                    signal: controller.signal
                  }).then(function (response) {
                    return response.json().then(function (body) { return { ok: response.ok, body: body }; });
                  }).then(function (result) {
                    window.clearTimeout(limite);
                    controlloEmail = false;
                    if (!result.ok) {
                      avvisa(messaggioEmail(result.body && result.body.reason));
                      return;
                    }
                    if (password.value.length < 6) {
                      avvisa("Attenzione: la password deve contenere almeno 6 caratteri.");
                      return;
                    }
                    avvisa("Stiamo accedendo al RUI per recuperare la rete dei tuoi intermediari…");
                    mostraAttesa();
                    var layerTitolo = document.querySelector("#attesa-rui .attesa-rui-titolo");
                    var layerNota = document.querySelector("#attesa-rui .attesa-rui-nota");
                    if (layerTitolo) layerTitolo.textContent = "Stiamo accedendo al RUI";
                    if (layerNota) layerNota.textContent = "Recuperiamo la rete dei tuoi intermediari. Può richiedere qualche minuto. Non chiudere la pagina.";
                    return fetch(location.pathname, {
                      method: "POST",
                      body: new FormData(form),
                      credentials: "same-origin",
                      redirect: "follow"
                    }).then(function (response) {
                      if (response.url && response.url !== location.href) {
                        location.assign(response.url);
                        return;
                      }
                      chiudiAttesa();
                      avvisa("Attenzione: la registrazione non è riuscita. Riprova.");
                    });
                  }).catch(function () {
                    window.clearTimeout(limite);
                    controlloEmail = false;
                    chiudiAttesa();
                    avvisa("Attenzione: non riesco a verificare l'indirizzo email. Riprova.");
                  });
                }, true);
                nome.addEventListener("input", suDato);
                cognome.addEventListener("input", suDato);
                rui.addEventListener("input", suDato);
                if (email) email.addEventListener("input", suAccesso);
                if (password) password.addEventListener("input", suAccesso);
              })();
        `}</Script>
      </form>
    </AccessFrame>
    </>
  );
}

function TextField({
  label,
  name,
  type = "text",
  autoComplete,
  disabled = false,
  maxLength,
  placeholder,
}: {
  label: string;
  name: string;
  type?: "text" | "email" | "password";
  autoComplete: string;
  disabled?: boolean;
  maxLength?: number;
  placeholder?: string;
}) {
  return (
    <label className="text-sm font-medium text-[#14222e]">
      {label}
      <input
        required
        type={type}
        name={name}
        autoComplete={autoComplete}
        disabled={disabled}
        maxLength={maxLength}
        placeholder={placeholder}
        className={`mt-1 w-full rounded-xl border border-[#14222e]/15 px-3 py-2 font-normal disabled:bg-[#f3eee4] disabled:text-[#8a7b6c] ${
          disabled ? "bg-[#f3eee4] text-[#8a7b6c]" : ""
        }`}
      />
    </label>
  );
}
