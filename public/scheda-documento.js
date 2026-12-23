(function () {
  var FRAZIONAMENTI = [
    ["annuale", "Annuale"],
    ["semestrale", "Semestrale"],
    ["quadrimestrale", "Quadrimestrale"],
    ["trimestrale", "Trimestrale"],
    ["mensile", "Mensile"],
  ];
  var CANALI = [
    ["mandato_diretto", "Diretta con la compagnia"],
    ["altra_agenzia", "Con altro intermediario"],
    ["altro_broker", "Altro Broker"],
  ];
  var PAGAMENTI = [
    ["pagamento_diretto", "Pagamento diretto"],
    ["contanti", "Contanti"],
    ["bonifico", "Bonifico"],
    ["carta_credito", "Carta di Credito"],
    ["carta_prepagata", "Carta Prepagata"],
    ["assegno", "Assegno"],
    ["altro", "Altro"],
  ];
  var RAMI_UFFICIALI = [
    ["1", "Infortuni"],
    ["2", "Malattia"],
    ["3", "Corpi di veicoli terrestri"],
    ["4", "Corpi di veicoli ferroviari"],
    ["5", "Corpi di veicoli aerei"],
    ["6", "Corpi di veicoli marittimi, lacustri e fluviali"],
    ["7", "Merci trasportate"],
    ["8", "Incendio ed elementi naturali"],
    ["9", "Altri danni ai beni"],
    ["10", "Responsabilità civile autoveicoli terrestri"],
    ["11", "Responsabilità civile aeromobili"],
    ["12", "Responsabilità civile veicoli marittimi, lacustri e fluviali"],
    ["13", "Responsabilità civile generale"],
    ["14", "Credito"],
    ["15", "Cauzione"],
    ["16", "Perdite pecuniarie"],
    ["17", "Tutela legale"],
    ["18", "Assistenza"],
    ["I", "Durata della vita umana"],
    ["II", "Nuzialità e natalità"],
    ["III", "Collegate a fondi o indici"],
    ["IV", "Malattia e non autosufficienza"],
    ["V", "Capitalizzazione"],
    ["VI", "Fondi collettivi"],
  ];
  var PRIMA_RATA = PAGAMENTI;
  var TIPI = [
    ["polizza", "Polizza / quietanza di pagamento"],
    ["libretto", "Libretto di circolazione"],
    ["identita", "Documento personale (CIE / CF / patente)"],
    ["mandato", "Schema / tabella provvigioni"],
    ["altro", "Contratto / fascicolo / altro"],
  ];

  function autoRamo(ramo) {
    var label = String(ramo || "").toLowerCase();
    return label === "auto" || label === "rca" || label.indexOf("auto ") === 0 || label.indexOf("rca ") === 0 || /\brca\b/.test(label);
  }

  function piegaRamo(value) {
    return String(value || "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
  }

  function senzaPunto(value) {
    return String(value || "").replace(/\./g, "").replace(/\s+/g, " ").trim();
  }

  function etichettaRamo(value) {
    var testo = senzaPunto(value);
    if (!testo) return "";
    var codice = testo.split(/\s+/)[0].toUpperCase();
    var perCodice = null;
    RAMI_UFFICIALI.forEach(function (voce) {
      if (voce[0].toUpperCase() === codice) perCodice = voce;
    });
    if (perCodice) return perCodice[0] + " " + perCodice[1];
    var ago = piegaRamo(testo);
    var simili = RAMI_UFFICIALI.filter(function (voce) {
      var nome = piegaRamo(voce[1]);
      return nome.indexOf(ago) !== -1 || ago.indexOf(nome) !== -1;
    });
    return simili.length === 1 ? simili[0][0] + " " + simili[0][1] : "";
  }

  function sedeDiretta(code) {
    var normalized = String(code || "").toUpperCase().replace(/[^0-9A-Z]/g, "");
    return normalized === "100" || /^0+$/.test(normalized);
  }

  function testo(value) {
    return value === null || value === undefined ? "" : String(value);
  }

  var FERMA = { spa: 1, srl: 1, sas: 1, snc: 1, assicurazioni: 1, assicurazione: 1, compagnia: 1, gruppo: 1 };

  function tokenNome(value) {
    return String(value || "")
      .toLowerCase()
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .replace(/[^a-z0-9]+/g, " ")
      .trim()
      .split(" ")
      .filter(function (token) { return token.length > 1 && !FERMA[token]; });
  }

  function nomiUguali(a, b) {
    var left = tokenNome(a);
    var right = tokenNome(b);
    if (!left.length || !right.length) return false;
    if (left.join(" ") === right.join(" ")) return true;
    var small = left.length <= right.length ? left : right;
    var large = left.length <= right.length ? right : left;
    return small.every(function (token) { return large.indexOf(token) !== -1; });
  }

  function chiaveProdotto(value) {
    var key = tokenNome(value).join(" ").replace(/\bcondominio pi\b/g, "condominio piu");
    if (/\bcondominio piu\b/.test(key)) return "unipolsai condominio piu";
    return key;
  }

  function prodottiUguali(a, b) {
    var left = chiaveProdotto(a);
    var right = chiaveProdotto(b);
    return left.length > 0 && left === right;
  }

  function tokenCompagnia(value) {
    return tokenNome(value).map(function (token) { return token === "unipolsai" ? "unipol" : token; });
  }

  function compagnieUguali(a, b) {
    if (nomiUguali(tokenCompagnia(a).join(" "), tokenCompagnia(b).join(" "))) return true;
    var left = String(a || "").split(/\s*\/\s*/).filter(function (part) { return part.trim(); });
    var right = String(b || "").split(/\s*\/\s*/).filter(function (part) { return part.trim(); });
    if (left.length < 2 && right.length < 2) return false;
    return left.some(function (part) {
      return right.some(function (other) {
        return nomiUguali(tokenCompagnia(part).join(" "), tokenCompagnia(other).join(" "));
      });
    });
  }

  function stessaEdizione(a, b) {
    var left = String(a || "").slice(0, 10);
    var right = String(b || "").slice(0, 10);
    if (!left || !right) return false;
    if (left === right) return true;
    if (left.slice(0, 7) !== right.slice(0, 7)) return false;
    return left.slice(8) === "01" || right.slice(8) === "01";
  }

  function etichettaData(iso) {
    var parti = String(iso || "").slice(0, 10).split("-");
    if (parti.length < 3 || !parti[0]) return iso;
    return parti[2] + "/" + parti[1] + "/" + parti[0];
  }

  function denaro(value) {
    if (value === null || value === undefined || value === "" || Number(value) === 0) return "";
    return String(value).replace(".", ",");
  }

  function leggiNumero(valore) {
    var testoNumero = String(valore || "").trim().replace(/\s/g, "");
    if (!testoNumero) return 0;
    if (testoNumero.indexOf(",") >= 0) testoNumero = testoNumero.replace(/\./g, "").replace(",", ".");
    var numero = Number(testoNumero);
    return isFinite(numero) ? numero : 0;
  }

  function euroTesto(numero) {
    return numero.toLocaleString("it-IT", { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + " €";
  }

  function calcolaPreventivo(form, conSub) {
    var auto = autoRamo(form.elements.ramo ? form.elements.ramo.value : "");
    var netto = leggiNumero(form.elements[auto ? "premioNettoRca" : "premioNetto"] ? form.elements[auto ? "premioNettoRca" : "premioNetto"].value : "");
    var accessorie = auto && form.elements.premioNettoAccessorie ? leggiNumero(form.elements.premioNettoAccessorie.value) : 0;
    var aliCampo = form.elements[auto ? "aliquotaRca" : "aliquota"];
    var ali = leggiNumero(aliCampo ? aliCampo.value : "");
    if ((!aliCampo || !String(aliCampo.value || "").trim()) && form.elements.aliquotaRca) {
      ali = leggiNumero(form.elements.aliquotaRca.value);
    }
    var aliAcc = auto && form.elements.aliquotaAccessorie ? leggiNumero(form.elements.aliquotaAccessorie.value) : ali;
    if (auto && form.elements.aliquotaAccessorie && !String(form.elements.aliquotaAccessorie.value || "").trim()) aliAcc = ali;
    var monte = (netto * ali + accessorie * aliAcc) / 100;
    var valleNum = 0;
    var conCollaboratore = conSub;
    if (conCollaboratore == null) {
      conCollaboratore = form.elements.presenzaCollaboratore && form.elements.presenzaCollaboratore.checked;
    }
    if (conCollaboratore && form.elements.aliquotaCollaboratore && String(form.elements.aliquotaCollaboratore.value || "").trim()) {
      var aliSub = leggiNumero(form.elements.aliquotaCollaboratore.value);
      var aliSubAcc = auto && form.elements.aliquotaCollaboratoreAccessorie && String(form.elements.aliquotaCollaboratoreAccessorie.value || "").trim()
        ? leggiNumero(form.elements.aliquotaCollaboratoreAccessorie.value)
        : aliSub;
      valleNum = (netto * aliSub + accessorie * aliSubAcc) / 100;
    }
    return {
      compagnia: euroTesto(monte),
      sub: valleNum > 0 ? euroTesto(valleNum) : "",
      monte: monte,
      valle: valleNum,
    };
  }

  function vocePreventivo(titolo, importo) {
    var riga = document.createElement("p");
    riga.className = "scheda-preventivo-voce";
    var nome = document.createElement("strong");
    nome.textContent = titolo;
    riga.appendChild(nome);
    riga.appendChild(document.createTextNode(" " + importo));
    return riga;
  }

  function tassiSubagente(payload, codice) {
    var chiave = String(codice || "").toUpperCase().replace(/[^0-9A-Z]/g, "");
    if (!chiave) return null;
    var legami = (payload.codici && payload.codici.legami) || [];
    var trovato = null;
    legami.forEach(function (item) {
      if (String(item.codice || "").toUpperCase().replace(/[^0-9A-Z]/g, "") === chiave) trovato = item;
    });
    if (!trovato || trovato.percentuale == null || trovato.percentuale === "") return null;
    return trovato;
  }

  function campo(etichetta, nome, valore, tipo) {
    var label = document.createElement("label");
    label.textContent = etichetta;
    var input = document.createElement("input");
    input.name = nome;
    input.value = testo(valore);
    if (tipo) input.type = tipo;
    label.appendChild(input);
    return label;
  }

  function segnaVuoti(radice) {
    if (!radice || !radice.querySelectorAll) return;
    radice.querySelectorAll("input, select, textarea").forEach(function (campoInput) {
      var tipo = campoInput.type;
      if (tipo === "checkbox" || tipo === "button" || tipo === "submit" || tipo === "file" || tipo === "hidden" || campoInput.readOnly) return;
      if (campoInput.disabled) {
        campoInput.classList.remove("scheda-vuoto");
        return;
      }
      campoInput.classList.toggle("scheda-vuoto", String(campoInput.value || "").trim() === "");
    });
  }

  function tastiSiNo(select) {
    select.addEventListener("keydown", function (event) {
      var key = event.key.toLowerCase();
      if (key !== "s" && key !== "n") return;
      event.preventDefault();
      event.stopPropagation();
      select.value = key === "s" ? "si" : "no";
      select.dispatchEvent(new Event("change", { bubbles: true }));
    });
  }

  function scelta(etichetta, nome, valore, opzioni) {
    var label = document.createElement("label");
    label.textContent = etichetta;
    var select = document.createElement("select");
    select.name = nome;
    opzioni.forEach(function (opzione) {
      var option = document.createElement("option");
      option.value = opzione[0];
      option.textContent = opzione[1];
      if (opzione[0] === valore) option.selected = true;
      select.appendChild(option);
    });
    label.appendChild(select);
    return label;
  }

  function titolo(testoTitolo) {
    var heading = document.createElement("h3");
    heading.textContent = testoTitolo;
    return heading;
  }

  function griglia() {
    var box = document.createElement("div");
    box.className = "scheda-griglia";
    return box;
  }

  function schedaBlocco(nome, nodi) {
    var box = document.createElement("section");
    box.className = "scheda-blocco";
    if (nome) box.appendChild(titolo(nome));
    nodi.forEach(function (nodo) {
      if (nodo) box.appendChild(nodo);
    });
    return box;
  }

  function scriviNota(nodo, nota) {
    var frase = "La polizza non verrà registrata.";
    var testo = nota || "";
    if (!nodo) return;
    if (testo.indexOf(frase) === -1) {
      nodo.textContent = testo;
      return;
    }
    nodo.textContent = "";
    testo.split(frase).forEach(function (pezzo, indice, tutti) {
      if (pezzo) nodo.appendChild(document.createTextNode(pezzo));
      if (indice < tutti.length - 1) {
        var forte = document.createElement("strong");
        forte.textContent = frase;
        forte.style.display = "block";
        forte.style.marginTop = "10px";
        forte.style.fontFamily = "Georgia, 'Times New Roman', serif";
        forte.style.fontSize = "18px";
        forte.style.fontWeight = "700";
        forte.style.color = "#14222e";
        nodo.appendChild(forte);
      }
    });
  }

  function maschera(titoloTesto, nota) {
    var vecchia = document.getElementById("attesa-rui");
    if (vecchia) vecchia.remove();
    var layer = document.createElement("div");
    layer.id = "attesa-rui";
    layer.className = "attesa-rui";
    layer.innerHTML = '<div class="attesa-rui-card"><div class="attesa-rui-anello"></div><p class="attesa-rui-titolo"></p><p class="attesa-rui-nota"></p></div>';
    layer.querySelector(".attesa-rui-titolo").textContent = titoloTesto;
    scriviNota(layer.querySelector(".attesa-rui-nota"), nota || "");
    document.body.appendChild(layer);
    return layer;
  }

  function chiudiMaschera() {
    var layer = document.getElementById("attesa-rui");
    if (layer) layer.remove();
  }

  function tipoFile(file) {
    if (file.type) return file.type;
    var nome = file.name.toLowerCase();
    if (/\.pdf$/.test(nome)) return "application/pdf";
    if (/\.png$/.test(nome)) return "image/png";
    if (/\.jpe?g$/.test(nome)) return "image/jpeg";
    return "application/pdf";
  }

  var rimuoviNodo = Node.prototype.removeChild;
  var sostituisciNodo = Node.prototype.replaceChild;
  var inserisciNodo = Node.prototype.insertBefore;
  var aggiungiNodo = Node.prototype.appendChild;
  function schedaProtetta(nodo) {
    if (!nodo) return false;
    if (nodo.id === "scheda-stili") return true;
    return nodo.id === "scheda-documento" && !nodo.chiusa;
  }
  function spostamentoBloccato(nodo) {
    return schedaProtetta(nodo) && !!nodo.parentNode;
  }
  Node.prototype.removeChild = function (figlio) {
    if (schedaProtetta(figlio)) return figlio;
    return rimuoviNodo.call(this, figlio);
  };
  Node.prototype.replaceChild = function (nuovo, vecchio) {
    if (schedaProtetta(vecchio)) return vecchio;
    return sostituisciNodo.call(this, nuovo, vecchio);
  };
  Node.prototype.insertBefore = function (nodo, riferimento) {
    if (spostamentoBloccato(nodo)) return nodo;
    return inserisciNodo.call(this, nodo, riferimento);
  };
  Node.prototype.appendChild = function (nodo) {
    if (spostamentoBloccato(nodo)) return nodo;
    return aggiungiNodo.call(this, nodo);
  };
  if (Element.prototype.remove) {
    var rimuoviDiretto = Element.prototype.remove;
    Element.prototype.remove = function () {
      if (schedaProtetta(this)) return;
      return rimuoviDiretto.call(this);
    };
  }
  if (Element.prototype.replaceWith) {
    var rimpiazzaCon = Element.prototype.replaceWith;
    Element.prototype.replaceWith = function () {
      if (schedaProtetta(this)) return;
      return rimpiazzaCon.apply(this, arguments);
    };
  }
  if (!document.getElementById("scheda-stili")) {
    var foglio = document.createElement("style");
    foglio.id = "scheda-stili";
    foglio.textContent = ".scheda-doc{position:fixed;z-index:60;inset:0;overflow:auto;overflow-anchor:none;background:#f3efe6;padding:16px;display:grid;grid-template-columns:minmax(0,1.25fr) minmax(420px,1fr);gap:16px;align-items:stretch}.scheda-pdf{position:sticky;top:0;display:flex;height:calc(100vh - 32px);min-height:0;flex-direction:column;overflow:hidden;border-radius:28px;background:#14222e}.scheda-pdf-testo{display:flex;align-items:center;justify-content:space-between;gap:12px;padding:12px 16px;color:#f6f1e8}.scheda-pdf-testo h2{margin:0;font-family:Georgia,Times New Roman,serif;font-size:28px}.scheda-pdf-testo p{margin:4px 0 0;font-size:12px}.scheda-pdf-testo a{color:#f6e7dc}.scheda-zoom{display:flex;gap:8px}.scheda-zoom button{width:36px;height:36px;border:0;border-radius:999px;background:#f6e7dc;color:#14222e;font-size:22px;line-height:1;cursor:pointer}.scheda-vista{display:block;width:100%;height:calc(100vh - 112px);flex:1;border:0;background:#fff}.scheda-dati{max-height:calc(100vh - 88px);overflow:auto;overflow-anchor:none;border-radius:28px;border:1px solid rgba(20,34,46,.1);background:#f6f1e8;padding:16px 16px 0;display:flex;flex-direction:column;gap:12px}.scheda-intro{padding:4px 6px 0}.scheda-dati h2,.scheda-dati h3{margin:0;color:#14222e}.scheda-dati h2{font-family:Georgia,Times New Roman,serif;font-size:28px}.scheda-blocco{background:#fff;border:1px solid rgba(20,34,46,.08);border-radius:20px;padding:14px 14px 16px}.scheda-blocco h3{font-family:Georgia,Times New Roman,serif;font-size:20px;letter-spacing:0;text-transform:none;color:#14222e}.scheda-sez{display:flex;align-items:center;justify-content:space-between;gap:12px;margin:0}.scheda-sez h3{margin:0}.scheda-dati .scheda-check{flex-direction:row;align-items:center}.scheda-lettura{margin:8px 0 0;color:#5e584f;font-size:14px;line-height:1.5}.scheda-griglia{display:grid;grid-template-columns:1fr 1fr;gap:12px;margin-top:12px}.scheda-blocco .scheda-griglia:first-child{margin-top:0}.scheda-dati label,.scheda-tipo,.scheda-sub{display:flex;flex-direction:column;gap:4px;color:#14222e;font-size:13px}.scheda-check{display:flex;flex-direction:row;align-items:center;gap:8px;font-weight:600}.scheda-check input{width:18px;height:18px;margin:0}.scheda-spunte{display:flex;flex-wrap:wrap;gap:22px;align-items:center;margin-top:4px}.scheda-griglia>.scheda-check{align-self:end;height:38px;margin:0;white-space:nowrap}.scheda-sub{gap:8px}.scheda-dati select:disabled{opacity:.45}.scheda-tipo{margin-bottom:12px}.scheda-dati input,.scheda-dati select,.scheda-tipo select{border:1px solid rgba(20,34,46,.15);border-radius:12px;padding:8px 10px;font-size:14px;background:#fff}.scheda-dati input.scheda-vuoto,.scheda-dati select.scheda-vuoto,.scheda-tipo select.scheda-vuoto{background:#f3eee4}.scheda-check input{width:18px;height:18px;margin:0;padding:0;border-radius:4px}.scheda-largo{grid-column:1/-1}.scheda-errore{margin:12px 0 0;border-radius:16px;background:#f8ece4;color:#8a3d16;padding:10px 12px;font-size:14px}.scheda-azioni{display:flex;gap:10px;position:sticky;bottom:0;margin:0 -16px;padding:12px 16px;background:#fff;border-top:1px solid rgba(20,34,46,.08)}.scheda-salva,.scheda-annulla{border:0;border-radius:999px;padding:10px 18px;font-weight:600;cursor:pointer}.scheda-salva{background:#14222e;color:#fff}.scheda-annulla{background:#fff;color:#14222e;box-shadow:inset 0 0 0 1px rgba(20,34,46,.15)}@media (max-width:900px){.scheda-doc,.scheda-griglia{grid-template-columns:1fr}}";
    aggiungiNodo.call(document.documentElement, foglio);
  }
  var comboFoglio = document.getElementById("scheda-combo-stili");
  if (!comboFoglio) {
    comboFoglio = document.createElement("style");
    comboFoglio.id = "scheda-combo-stili";
    aggiungiNodo.call(document.documentElement, comboFoglio);
  }
  comboFoglio.textContent = [
    ".attesa-rui{position:fixed;inset:0;z-index:80;display:flex;align-items:center;justify-content:center;background:rgba(243,239,230,.94);padding:max(8px,env(safe-area-inset-top)) max(8px,env(safe-area-inset-right)) max(8px,env(safe-area-inset-bottom)) max(8px,env(safe-area-inset-left));overflow:hidden}",
    ".attesa-rui-con-pdf{align-items:stretch}",
    ".attesa-rui-layout{display:grid;grid-template-columns:minmax(0,1.25fr) minmax(360px,480px);gap:14px;width:min(1180px,100%);height:min(92dvh,920px);max-height:min(92dvh,920px);min-height:0}",
    ".attesa-rui-layout .scheda-pdf{height:100%;min-height:0;border-radius:22px}",
    ".attesa-rui-layout .scheda-vista{height:calc(100% - 72px)}",
    ".attesa-rui-layout .attesa-rui-card{width:100%;height:100%;max-height:none}",
    ".attesa-rui-card{width:min(440px,calc(100% - 16px));max-height:min(90dvh,640px);display:flex;flex-direction:column;min-height:0;overflow:hidden;border-radius:22px;background:#fff;padding:22px 20px 16px;text-align:center;box-shadow:0 24px 60px rgba(20,34,46,.08)}",
    ".attesa-rui-card-form{width:min(480px,calc(100% - 16px));text-align:left;padding:16px 14px 12px;max-height:min(92dvh,100%)}",
    ".attesa-rui-titolo{margin:0;flex:0 0 auto;font-family:Georgia,Times New Roman,serif;font-size:26px;line-height:1.25;color:#14222e}",
    ".attesa-rui-card-form .attesa-rui-titolo{font-size:22px}",
    ".attesa-rui-nota{margin:10px 0 0;flex:0 0 auto;color:#5e584f;font-size:14px;line-height:1.4}",
    ".attesa-rui-card-form .attesa-rui-nota{font-size:13px}",
    ".attesa-rui-form{display:flex;flex-direction:column;min-height:0;flex:1 1 auto;overflow:hidden;margin-top:12px}",
    ".attesa-rui-corpo{flex:1 1 auto;min-height:0;overflow-x:hidden;overflow-y:auto;-webkit-overflow-scrolling:touch;overscroll-behavior:contain;display:flex;flex-direction:column;gap:10px;padding-right:2px}",
    ".attesa-rui-scelta{display:flex;justify-content:center;gap:10px;flex:0 0 auto;margin-top:12px;padding-top:10px;border-top:1px solid rgba(20,34,46,.08)}",
    ".rui-cella-titolo{display:flex;align-items:flex-start;gap:10px}",
    ".rui-cella-titolo input[type=checkbox]{width:18px;height:18px;margin:3px 0 0;flex:0 0 auto}",
    "@supports not (height:1dvh){.attesa-rui-card{max-height:min(90vh,640px)}.attesa-rui-card-form{max-height:min(92vh,100%)}.attesa-rui-layout{height:min(92vh,920px);max-height:min(92vh,920px)}}",
    "@media (max-width:900px){.attesa-rui-layout{grid-template-columns:1fr;height:auto;max-height:min(96dvh,100%);overflow:auto}.attesa-rui-layout .scheda-pdf{height:min(42vh,360px)}.attesa-rui-layout .scheda-vista{height:calc(100% - 64px)}.attesa-rui-con-pdf{align-items:flex-start;overflow:auto}}",
    ".scheda-esito{position:fixed;inset:0;z-index:100;display:flex;align-items:center;justify-content:center;background:rgba(243,239,230,.94);padding:max(12px,env(safe-area-inset-top)) max(12px,env(safe-area-inset-right)) max(12px,env(safe-area-inset-bottom)) max(12px,env(safe-area-inset-left));overflow:hidden}.scheda-esito-card{width:min(720px,100%);max-height:min(92dvh,820px);display:flex;flex-direction:column;min-height:0;overflow:hidden;border-radius:20px;background:#fff;padding:18px 18px 14px;box-shadow:0 18px 40px rgba(20,34,46,.1)}.scheda-esito-anello{width:40px;height:40px;margin:0 auto 12px;flex:0 0 auto;border-radius:50%;border:3px solid #f3e6dc;border-top-color:#c45c26;animation:attesa-rui-giro .85s linear infinite}.scheda-esito-card h2{margin:0;flex:0 0 auto;font-family:Georgia,Times New Roman,serif;font-size:26px;line-height:1.25;color:#14222e;text-align:center}.scheda-esito-corpo{flex:1 1 auto;min-height:0;overflow-x:hidden;overflow-y:auto;-webkit-overflow-scrolling:touch;overscroll-behavior:contain;margin-top:14px;padding-right:2px;display:flex;flex-direction:column;gap:14px}.scheda-esito-sezione{display:flex;flex-direction:column;gap:8px}.scheda-esito-sezione-titolo{margin:0;font-family:Georgia,Times New Roman,serif;font-size:15px;line-height:1.2;color:#14222e}.scheda-esito-griglia{display:grid;grid-template-columns:1fr 1fr;gap:8px 10px}.scheda-esito-voce{border-radius:10px;background:#f6f1e8;padding:8px 10px}.scheda-esito-voce span{display:block;color:#6d655c;font-size:11px;line-height:1.25}.scheda-esito-voce strong{display:block;margin-top:2px;color:#14222e;font-size:14px;font-weight:600;line-height:1.3;overflow-wrap:anywhere}.scheda-esito-largo{grid-column:1/-1}.scheda-esito-nota{margin:0;color:#5e584f;font-size:13px;line-height:1.4}.scheda-esito-azioni{display:flex;justify-content:center;flex:0 0 auto;margin-top:12px;padding-top:10px;border-top:1px solid rgba(20,34,46,.08)}.scheda-esito-azioni .scheda-salva{padding:10px 18px;font-size:14px}@media (max-width:700px){.scheda-esito-griglia{grid-template-columns:1fr}.scheda-esito-card{max-height:min(94dvh,100%);width:min(560px,100%)}}@supports not (height:1dvh){.scheda-esito-card{max-height:min(92vh,820px)}} .scheda-combo{display:flex;align-items:stretch}.scheda-dati .scheda-combo input{flex:1;min-width:0;border-top-right-radius:0;border-bottom-right-radius:0}.scheda-combo-apri{border:1px solid rgba(20,34,46,.15);border-left:0;border-radius:0 12px 12px 0;background:#fff;padding:0 12px;cursor:pointer;color:#14222e;font-size:16px;line-height:1}.scheda-dati .scheda-combo:has(input.scheda-vuoto) .scheda-combo-apri{background:#f3eee4}.scheda-combo-elenco{position:fixed;z-index:80;max-height:240px;overflow:auto;background:#fff;border:1px solid rgba(20,34,46,.15);border-radius:12px;box-shadow:0 12px 32px rgba(20,34,46,.16);padding:6px}.scheda-combo-voce,.scheda-combo-vuoto{display:block;width:100%;text-align:left;border:0;background:transparent;border-radius:8px;padding:8px 10px;font-size:14px;color:#14222e}.scheda-combo-voce{cursor:pointer}.scheda-combo-voce:hover,.scheda-combo-voce:focus{background:#f6f1e8}.scheda-combo-vuoto{color:#5e584f}",
  ].join("");
  function mostraErrore(avviso) {
    var sezione = avviso.closest ? avviso.closest("#scheda-documento") : null;
    if (sezione) {
      sezione.scorrimentoLibero = true;
      setTimeout(function () { sezione.scorrimentoLibero = false; }, 400);
    }
    avviso.scrollIntoView({ block: "nearest" });
  }
  function ancoraScorrimento(box, sezione) {
    if (!box || box.ancoraScorrimento) return;
    box.ancoraScorrimento = true;
    var y = box.scrollTop;
    var gesto = 0;
    var ripristino = false;
    function segna() { gesto = Date.now(); }
    box.addEventListener("wheel", segna, { passive: true });
    box.addEventListener("touchmove", segna, { passive: true });
    box.addEventListener("pointerdown", segna, { passive: true });
    box.addEventListener("keydown", segna);
    box.addEventListener("scroll", function () {
      if (ripristino) {
        ripristino = false;
        y = box.scrollTop;
        return;
      }
      var ora = box.scrollTop;
      if (ora < 2 && y > 30 && Date.now() - gesto > 250 && !(sezione && sezione.scorrimentoLibero)) {
        ripristino = true;
        box.scrollTop = y;
        return;
      }
      y = ora;
    }, { passive: true });
  }

  function proteggiScheda(sezione) {
    sezione.chiusa = false;
    window.__brokeraiSchedaViva = sezione;
    sezione.chiudi = function (opzioni) {
      sezione.chiusa = true;
      if (window.__brokeraiSchedaViva === sezione) window.__brokeraiSchedaViva = null;
      if (sezione.parentNode) rimuoviNodo.call(sezione.parentNode, sezione);
      if (!opzioni || !opzioni.sostituisci) {
        dimenticaScheda();
        window.__brokeraiCondizioniFile = null;
        window.__brokeraiQuietanzaFile = null;
        window.__brokeraiSorgenti = null;
      }
      if (!document.getElementById("scheda-documento")) document.body.classList.remove("revisione-aperta");
    };
  }
  function chiudiScheda(sezione) {
    if (sezione.chiudi) sezione.chiudi();
    else sezione.remove();
  }

  function memorizzaFile(file) {
    var richiesta = indexedDB.open("brokerai-scheda", 1);
    richiesta.onupgradeneeded = function () {
      richiesta.result.createObjectStore("file");
    };
    richiesta.onsuccess = function () {
      richiesta.result.transaction("file", "readwrite").objectStore("file").put(file, "documento");
    };
  }
  function leggiFile() {
    return new Promise(function (resolve) {
      var richiesta = indexedDB.open("brokerai-scheda", 1);
      richiesta.onupgradeneeded = function () {
        richiesta.result.createObjectStore("file");
      };
      richiesta.onerror = function () { resolve(null); };
      richiesta.onsuccess = function () {
        var lettura = richiesta.result.transaction("file", "readonly").objectStore("file").get("documento");
        lettura.onerror = function () { resolve(null); };
        lettura.onsuccess = function () { resolve(lettura.result || null); };
      };
    });
  }
  function dimenticaScheda() {
    try { sessionStorage.removeItem("brokerai-scheda"); } catch (e) {}
    var richiesta = indexedDB.open("brokerai-scheda", 1);
    richiesta.onsuccess = function () {
      if (!richiesta.result.objectStoreNames.contains("file")) return;
      richiesta.result.transaction("file", "readwrite").objectStore("file").delete("documento");
    };
  }
  function memorizzaCampi(payload, form) {
    if (!form) return;
    try {
      if (sessionStorage.getItem("brokerai-fase") === "salvataggio" || sessionStorage.getItem("brokerai-esito")) return;
    } catch (e) {}
    var valori = {};
    Array.prototype.forEach.call(form.elements, function (elemento) {
      if (!elemento.name || elemento.type === "file" || elemento.type === "submit") return;
      valori[elemento.name] = elemento.type === "checkbox" ? (elemento.checked ? "1" : "") : elemento.value;
    });
    var sezione = form.closest ? form.closest("#scheda-documento") : null;
    try {
      sessionStorage.setItem("brokerai-scheda", JSON.stringify({
        payload: payload,
        valori: valori,
        scrollDati: form.scrollTop || 0,
        scrollScheda: sezione ? sezione.scrollTop || 0 : 0,
      }));
    } catch (e) {}
  }

  function anteprima(file) {
    var tipo = tipoFile(file);
    var sorgente = file.type === tipo ? file : new Blob([file], { type: tipo });
    var url = URL.createObjectURL(sorgente);
    var pannello = document.createElement("div");
    pannello.className = "scheda-pdf";
    var intestazione = document.createElement("div");
    intestazione.className = "scheda-pdf-testo";
    var heading = document.createElement("h2");
    heading.textContent = "Documento";
    var nota = document.createElement("p");
    var apriFile = document.createElement("a");
    apriFile.href = url;
    apriFile.target = "_blank";
    apriFile.rel = "noopener";
    apriFile.textContent = file.name;
    nota.appendChild(apriFile);
    var zoom = 90;
    var comandi = document.createElement("div");
    comandi.className = "scheda-zoom";
    var meno = document.createElement("button");
    meno.type = "button";
    meno.textContent = "−";
    var piu = document.createElement("button");
    piu.type = "button";
    piu.textContent = "+";
    comandi.appendChild(meno);
    comandi.appendChild(piu);
    var titoli = document.createElement("div");
    titoli.appendChild(heading);
    titoli.appendChild(nota);
    intestazione.appendChild(titoli);
    intestazione.appendChild(comandi);
    pannello.appendChild(intestazione);
    var vista;
    if (tipo.indexOf("image/") === 0) {
      vista = document.createElement("img");
      vista.className = "scheda-vista";
      vista.alt = "Documento " + file.name;
      pannello.appendChild(vista);
    } else {
      vista = document.createElement("embed");
      vista.className = "scheda-vista";
      vista.type = "application/pdf";
      pannello.appendChild(vista);
    }
    function mostraZoom() {
      if (vista.tagName === "IMG") {
        vista.style.width = zoom + "%";
        vista.style.maxWidth = "none";
        vista.style.height = "auto";
        vista.src = url;
        return;
      }
      vista.src = url + "#navpanes=0&zoom=" + zoom;
    }
    meno.addEventListener("click", function () {
      zoom = Math.max(50, zoom - 10);
      mostraZoom();
    });
    piu.addEventListener("click", function () {
      zoom = Math.min(200, zoom + 10);
      mostraZoom();
    });
    mostraZoom();
    return { pannello: pannello, url: url };
  }

  function erroreBox() {
    var box = document.createElement("p");
    box.className = "scheda-errore";
    box.hidden = true;
    return box;
  }

  function azioni(salva, annulla) {
    var box = document.createElement("div");
    box.className = "scheda-azioni";
    var conferma = document.createElement("button");
    conferma.type = "submit";
    conferma.className = "scheda-salva";
    conferma.textContent = "Salva";
    var chiudi = document.createElement("button");
    chiudi.type = "button";
    chiudi.className = "scheda-annulla";
    chiudi.textContent = "Annulla";
    chiudi.addEventListener("click", annulla);
    box.appendChild(conferma);
    box.appendChild(chiudi);
    salva.bottone = conferma;
    return box;
  }

  function schedaPolizza(file, payload, stato) {
    var draft = payload.draft || {};
    var memoria = payload.memoria || {};
    var ramo = draft.ramo || memoria.ramo || "";
    var codiceRamo = etichettaRamo(draft.codiceRamo || memoria.codiceRamo);
    var aliquotaRca = memoria.aliquotaRca === null || memoria.aliquotaRca === undefined ? "" : denaro(memoria.aliquotaRca);
    var aliquotaAccessorie = memoria.aliquotaAccessorie === null || memoria.aliquotaAccessorie === undefined ? aliquotaRca : denaro(memoria.aliquotaAccessorie);
    var form = document.createElement("form");
    form.className = "scheda-dati";
    var heading = document.createElement("h2");
    heading.textContent = "Registra la polizza";
    var lettura = document.createElement("p");
    lettura.className = "scheda-lettura";
    lettura.textContent = draft.lettura || "";
    var avviso = erroreBox();
    var introduzione = document.createElement("div");
    introduzione.className = "scheda-intro";
    introduzione.appendChild(heading);
    if (draft.lettura) introduzione.appendChild(lettura);
    introduzione.appendChild(avviso);
    form.appendChild(introduzione);

    var contratto = griglia();
    contratto.appendChild(campo("Compagnia", "compagnia", draft.compagnia));
    contratto.appendChild(campo("Numero Polizza", "numeroPolizza", draft.numeroPolizza));
    contratto.appendChild(campo("Contraente", "contraente", draft.contraente));
    contratto.appendChild(campo("C.F./P.IVA", "codiceFiscale", draft.codiceFiscale));
    form.appendChild(schedaBlocco("Polizza e contraente", [contratto]));

    var prodotto = griglia();
    var prodottoEtichetta = document.createElement("label");
    prodottoEtichetta.textContent = "Denominazione prodotto";
    var combo = document.createElement("div");
    combo.className = "scheda-combo";
    var prodottoCampo = document.createElement("input");
    prodottoCampo.name = "prodotto";
    prodottoCampo.autocomplete = "off";
    var apriProdotti = document.createElement("button");
    apriProdotti.type = "button";
    apriProdotti.className = "scheda-combo-apri";
    apriProdotti.setAttribute("aria-label", "Mostra i prodotti della compagnia");
    apriProdotti.textContent = "▾";
    var elencoProdotti = document.createElement("div");
    elencoProdotti.className = "scheda-combo-elenco";
    elencoProdotti.hidden = true;
    combo.appendChild(prodottoCampo);
    combo.appendChild(apriProdotti);
    aggiungiNodo.call(document.documentElement, elencoProdotti);
    prodottoEtichetta.appendChild(combo);
    prodotto.appendChild(prodottoEtichetta);
    var ramoCampo = campo("Linea prodotto", "ramo", ramo);
    prodotto.appendChild(ramoCampo);
    var codiceEtichetta = document.createElement("label");
    codiceEtichetta.textContent = "Codice ramo";
    var comboRamo = document.createElement("div");
    comboRamo.className = "scheda-combo";
    var codiceCampo = document.createElement("input");
    codiceCampo.name = "codiceRamo";
    codiceCampo.autocomplete = "off";
    codiceCampo.value = codiceRamo;
    var apriRami = document.createElement("button");
    apriRami.type = "button";
    apriRami.className = "scheda-combo-apri";
    apriRami.setAttribute("aria-label", "Mostra i codici ramo ufficiali");
    apriRami.textContent = "▾";
    var elencoRami = document.createElement("div");
    elencoRami.className = "scheda-combo-elenco";
    elencoRami.hidden = true;
    comboRamo.appendChild(codiceCampo);
    comboRamo.appendChild(apriRami);
    aggiungiNodo.call(document.documentElement, elencoRami);
    codiceEtichetta.appendChild(comboRamo);
    prodotto.appendChild(codiceEtichetta);
    var dataCga = document.createElement("label");
    dataCga.className = "scheda-largo";
    dataCga.textContent = "Data validità condizioni generali di assicurazione";
    var rigaData = document.createElement("span");
    rigaData.className = "scheda-data-cga";
    var mostraData = document.createElement("input");
    mostraData.type = "text";
    mostraData.readOnly = true;
    mostraData.tabIndex = -1;
    mostraData.setAttribute("aria-label", "Data validità condizioni generali di assicurazione");
    var valoreData = document.createElement("input");
    valoreData.type = "hidden";
    valoreData.name = "decorrenzaOriginaria";
    var cancellaData = document.createElement("button");
    cancellaData.type = "button";
    cancellaData.className = "scheda-cancella";
    cancellaData.textContent = "Cancella";
    function scriviDataCga(iso) {
      var valida = /^\d{4}-\d{2}-\d{2}$/.test(iso || "") ? iso : "";
      valoreData.value = valida;
      mostraData.value = valida ? valida.slice(8, 10) + "/" + valida.slice(5, 7) + "/" + valida.slice(0, 4) : "";
      mostraData.classList.toggle("scheda-riconosciuta", Boolean(valida));
      cancellaData.hidden = !valida;
    }
    scriviDataCga(draft.decorrenzaOriginaria);
    cancellaData.addEventListener("click", function () {
      scriviDataCga("");
      segnaVuoti(form);
    });
    rigaData.appendChild(mostraData);
    rigaData.appendChild(cancellaData);
    dataCga.appendChild(rigaData);
    dataCga.appendChild(valoreData);
    prodotto.appendChild(dataCga);
    var targa = campo("Targa", "targa", draft.targa);
    targa.className = "solo-auto";
    prodotto.appendChild(targa);
    form.appendChild(schedaBlocco("Prodotto", [prodotto]));

    var catalogo = payload.catalogo || [];
    function edizioniDella(compagnia) {
      var viste = [];
      catalogo.forEach(function (voce) {
        var nome = String(voce.prodotto || "").trim();
        var data = String(voce.validoDa || "").slice(0, 10);
        var fine = String(voce.validoA || "").slice(0, 10);
        if (!nome || !data || !compagnieUguali(voce.compagnia, compagnia)) return;
        var gia = null;
        viste.forEach(function (item) {
          if (prodottiUguali(item.prodotto, nome) && stessaEdizione(item.validoDa, data)) gia = item;
        });
        if (!gia) {
          viste.push({ prodotto: nome, validoDa: data, validoA: fine });
          return;
        }
        if (gia.validoDa.slice(8) === "01" && data.slice(8) !== "01") {
          gia.validoDa = data;
          gia.validoA = fine;
        }
        if (!gia.validoA && fine) gia.validoA = fine;
        if (gia.prodotto.length < nome.length) gia.prodotto = nome;
      });
      return viste;
    }
    function prodottiUnici(compagnia) {
      var gruppi = [];
      edizioniDella(compagnia).forEach(function (item) {
        var gia = null;
        gruppi.forEach(function (voce) {
          if (prodottiUguali(voce.prodotto, item.prodotto)) gia = voce;
        });
        if (!gia) gruppi.push({ prodotto: item.prodotto });
        else if (gia.prodotto.length < item.prodotto.length) gia.prodotto = item.prodotto;
      });
      gruppi.sort(function (a, b) { return a.prodotto.localeCompare(b.prodotto, "it"); });
      return gruppi;
    }
    function dataInVigore(compagnia, nome, decorrenza) {
      var limite = String(decorrenza || "").slice(0, 10);
      if (!/^\d{4}-\d{2}-\d{2}$/.test(limite) || !nome) return "";
      var valide = edizioniDella(compagnia).filter(function (item) {
        return prodottiUguali(item.prodotto, nome) && item.validoDa <= limite && (!item.validoA || item.validoA >= limite);
      });
      if (!valide.length) return "";
      valide.sort(function (a, b) { return b.validoDa.localeCompare(a.validoDa); });
      return valide[0].validoDa;
    }
    function prodottoScelto(compagnia, nome) {
      var trovati = prodottiUnici(compagnia).filter(function (item) { return prodottiUguali(item.prodotto, nome); });
      return trovati.length === 1 ? trovati[0].prodotto : "";
    }
    function applicaData(nome, decorrenza) {
      var scelto = prodottoScelto(form.elements.compagnia.value, nome);
      var dalFascicolo = scelto ? dataInVigore(form.elements.compagnia.value, scelto, decorrenza) : "";
      if (dalFascicolo) scriviDataCga(dalFascicolo);
    }
    function chiudiElenco() {
      elencoProdotti.hidden = true;
      elencoProdotti.innerHTML = "";
    }
    function apriElenco() {
      var prodotti = prodottiUnici(form.elements.compagnia.value);
      elencoProdotti.innerHTML = "";
      if (!prodotti.length) {
        var vuoto = document.createElement("p");
        vuoto.className = "scheda-combo-vuoto";
        vuoto.textContent = "Nessun fascicolo per questa compagnia";
        elencoProdotti.appendChild(vuoto);
      }
      prodotti.forEach(function (item) {
        var voce = document.createElement("button");
        voce.type = "button";
        voce.className = "scheda-combo-voce";
        voce.textContent = item.prodotto;
        voce.addEventListener("mousedown", function (event) {
          event.preventDefault();
          prodottoCampo.value = item.prodotto;
          applicaData(item.prodotto, leggiDecorrenza());
          segnaVuoti(form);
          chiudiElenco();
        });
        elencoProdotti.appendChild(voce);
      });
      var riquadro = prodottoCampo.getBoundingClientRect();
      elencoProdotti.style.left = riquadro.left + "px";
      elencoProdotti.style.top = (riquadro.bottom + 4) + "px";
      elencoProdotti.style.width = riquadro.width + "px";
      elencoProdotti.hidden = false;
    }
    function riempiProdotti(compagnia, nome, decorrenza) {
      prodottoCampo.value = prodottoScelto(compagnia, nome) || nome || "";
      applicaData(prodottoCampo.value, decorrenza);
    }
    function leggiDecorrenza() {
      return form.elements.decorrenza ? form.elements.decorrenza.value : draft.decorrenza;
    }
    prodottoCampo.addEventListener("focus", apriElenco);
    prodottoCampo.addEventListener("input", function () {
      applicaData(prodottoCampo.value, leggiDecorrenza());
      if (!elencoProdotti.hidden) apriElenco();
    });
    prodottoCampo.addEventListener("change", function () {
      applicaData(prodottoCampo.value, leggiDecorrenza());
    });
    apriProdotti.addEventListener("mousedown", function (event) {
      event.preventDefault();
      event.stopPropagation();
      if (elencoProdotti.hidden) apriElenco();
      else chiudiElenco();
    });
    document.addEventListener("mousedown", function chiudiSeFuori(event) {
      if (!combo.isConnected) {
        if (elencoProdotti.parentNode) rimuoviNodo.call(elencoProdotti.parentNode, elencoProdotti);
        document.removeEventListener("mousedown", chiudiSeFuori);
        return;
      }
      if (elencoProdotti.hidden) return;
      if (combo.contains(event.target) || elencoProdotti.contains(event.target)) return;
      chiudiElenco();
    });
    form.addEventListener("scroll", chiudiElenco, true);
    form.elements.compagnia.addEventListener("input", function () {
      riempiProdotti(form.elements.compagnia.value, prodottoCampo.value, leggiDecorrenza());
      aggiornaMandato();
    });
    riempiProdotti(draft.compagnia, draft.prodotto, draft.decorrenza);

    function ramiVisibili(query) {
      var testo = String(query || "").trim();
      var ago = piegaRamo(testo);
      if (!ago) return RAMI_UFFICIALI.slice();
      var ufficiale = etichettaRamo(testo);
      if (ufficiale && piegaRamo(ufficiale) === ago) return RAMI_UFFICIALI.slice();
      var soloCodice = /^[0-9]+$/.test(ago) || /^[ivx]+$/.test(ago);
      return RAMI_UFFICIALI.filter(function (voce) {
        var codice = voce[0].toLowerCase();
        var nome = piegaRamo(voce[1]);
        if (soloCodice) return codice.indexOf(ago) === 0;
        return nome.indexOf(ago) !== -1 || (codice + " " + nome).indexOf(ago) !== -1;
      });
    }
    var bloccaRami = false;
    function chiudiRami() {
      elencoRami.hidden = true;
      elencoRami.innerHTML = "";
    }
    function mostraRami(tutti) {
      if (bloccaRami) return;
      var voci = tutti ? RAMI_UFFICIALI.slice() : ramiVisibili(codiceCampo.value);
      elencoRami.innerHTML = "";
      if (!voci.length) {
        var vuoto = document.createElement("p");
        vuoto.className = "scheda-combo-vuoto";
        vuoto.textContent = "Nessun codice ufficiale";
        elencoRami.appendChild(vuoto);
      }
      voci.forEach(function (voce) {
        var bottone = document.createElement("button");
        bottone.type = "button";
        bottone.className = "scheda-combo-voce";
        bottone.textContent = voce[0] + " " + voce[1];
        bottone.addEventListener("mousedown", function (event) {
          event.preventDefault();
          event.stopPropagation();
          bloccaRami = true;
          codiceCampo.value = voce[0] + " " + voce[1];
          segnaVuoti(form);
          chiudiRami();
          setTimeout(function () { bloccaRami = false; }, 300);
        });
        elencoRami.appendChild(bottone);
      });
      var riquadro = codiceCampo.getBoundingClientRect();
      elencoRami.style.left = riquadro.left + "px";
      elencoRami.style.top = (riquadro.bottom + 4) + "px";
      elencoRami.style.width = Math.max(riquadro.width, 280) + "px";
      elencoRami.hidden = false;
      elencoRami.scrollTop = 0;
    }
    function confermaRamo() {
      var pulito = senzaPunto(codiceCampo.value);
      codiceCampo.value = etichettaRamo(pulito) || pulito;
    }
    codiceCampo.addEventListener("focus", function () {
      if (bloccaRami || etichettaRamo(codiceCampo.value)) return;
      mostraRami(false);
    });
    codiceCampo.addEventListener("input", function () {
      if (bloccaRami) return;
      mostraRami(false);
    });
    codiceCampo.addEventListener("blur", function () {
      confermaRamo();
      chiudiRami();
    });
    apriRami.addEventListener("mousedown", function (event) {
      event.preventDefault();
      event.stopPropagation();
      if (elencoRami.hidden) {
        var giaScelto = etichettaRamo(codiceCampo.value);
        codiceCampo.focus();
        mostraRami(!!giaScelto);
      } else chiudiRami();
    });
    document.addEventListener("mousedown", function chiudiRamiSeFuori(event) {
      if (!comboRamo.isConnected) {
        if (elencoRami.parentNode) rimuoviNodo.call(elencoRami.parentNode, elencoRami);
        document.removeEventListener("mousedown", chiudiRamiSeFuori);
        return;
      }
      if (elencoRami.hidden) return;
      if (comboRamo.contains(event.target) || elencoRami.contains(event.target)) return;
      chiudiRami();
    });
    form.addEventListener("scroll", chiudiRami, true);

    var scadenze = griglia();
    scadenze.appendChild(scelta("Frazionamento", "frazionamento", draft.frazionamento || "annuale", FRAZIONAMENTI));
    scadenze.appendChild(campo("Decorrenza", "decorrenza", draft.decorrenza, "date"));
    scadenze.appendChild(campo("Prossima Scadenza Rata", "prossimaScadenza", draft.prossimaScadenza, "date"));
    scadenze.appendChild(campo("Scadenza Annuale", "scadenza", draft.scadenza, "date"));
    form.appendChild(schedaBlocco("Periodo", [scadenze]));
    form.elements.decorrenza.addEventListener("change", function () {
      applicaData(prodottoCampo.value, form.elements.decorrenza.value);
    });

    var economia = griglia();
    var rca = campo("Premio Netto RCA", "premioNettoRca", denaro(draft.premioNettoRca || draft.premioNetto));
    var aliRca = campo("Provvigione agenzia RCA %", "aliquotaRca", aliquotaRca);
    var accessorie = campo("Premio Netto Garanzie Aggiuntive", "premioNettoAccessorie", denaro(draft.premioNettoAccessorie));
    var aliAcc = campo("Provvigione agenzia accessorie %", "aliquotaAccessorie", aliquotaAccessorie);
    var netto = campo("Premio Netto", "premioNetto", denaro(draft.premioNetto));
    var ali = campo("Provvigione agenzia %", "aliquota", aliquotaRca);
    rca.className = "solo-auto";
    aliRca.className = "solo-auto";
    accessorie.className = "solo-auto";
    aliAcc.className = "solo-auto";
    netto.className = "solo-altri";
    ali.className = "solo-altri";
    economia.appendChild(rca);
    economia.appendChild(aliRca);
    economia.appendChild(accessorie);
    economia.appendChild(aliAcc);
    economia.appendChild(netto);
    economia.appendChild(ali);
    var imposte = campo("Imposte", "imposte", denaro(draft.imposte));
    var ssn = campo("Contributo SSN", "contributoSsn", denaro(draft.contributoSsn));
    ssn.className = "solo-auto";
    var lordo = campo("Premio Lordo", "premioLordo", denaro(draft.premioLordo));
    economia.appendChild(imposte);
    economia.appendChild(lordo);
    economia.appendChild(ssn);
    var memoriaNota = document.createElement("p");
    memoriaNota.className = "scheda-lettura";
    var compagniaGia = memoria.aliquotaRca !== null && memoria.aliquotaRca !== undefined;
    if (compagniaGia) {
      aliRca.hidden = true;
      aliAcc.hidden = true;
      ali.hidden = true;
      aliRca.dataset.memorizzata = "1";
      aliAcc.dataset.memorizzata = "1";
      ali.dataset.memorizzata = "1";
      memoriaNota.hidden = true;
    } else {
      memoriaNota.textContent = "Manca la provvigione dell'agenzia. Indica il valore: per questo prodotto resta registrata e non ti verrà più chiesta.";
    }
    form.appendChild(schedaBlocco("Premi", [economia, memoriaNota]));

    var riconosciuto = payload.intermediarioTrovato && payload.intermediarioTrovato.rui && !intermediarioNostro(payload.intermediarioTrovato)
      ? payload.intermediarioTrovato
      : null;
    var canale = riconosciuto
      ? (riconosciuto.canale || "altra_agenzia")
      : (agenziaNostra(draft) ? "mandato_diretto" : "altra_agenzia");
    var legame = griglia();
    legame.appendChild(campo("Codice agenzia", "codiceAgenzia", draft.codiceAgenzia));
    legame.appendChild(scelta("Collaborazione", "canale", canale, CANALI));
    var fornitoreMonte = campo("Intermediario", "fornitoreMonte", "");
    fornitoreMonte.hidden = true;
    legame.appendChild(fornitoreMonte);
    var collaborazione = cellaRui(function (trovato) {
      form.elements.fornitoreMonte.value = etichettaIntermediario(trovato);
      if (trovato && trovato.canale && canaleEsterno(form.elements.canale.value)) form.elements.canale.value = trovato.canale;
      segnaVuoti(form);
    });
    collaborazione.box.className = "scheda-largo";
    legame.appendChild(collaborazione.box);
    var segno = document.createElement("label");
    segno.className = "scheda-check";
    var segnoCollaboratore = document.createElement("input");
    segnoCollaboratore.type = "checkbox";
    segnoCollaboratore.name = "presenzaCollaboratore";
    segno.appendChild(segnoCollaboratore);
    segno.appendChild(document.createTextNode("Subagente"));
    legame.appendChild(segno);
    function aggiornaMandato() {
      var diretto = !canaleEsterno(form.elements.canale.value);
      var compagnia = form.elements.compagnia.value.trim();
      collaborazione.box.hidden = diretto;
      if (diretto) {
        form.elements.fornitoreMonte.value = compagnia;
      } else if (form.elements.fornitoreMonte.value.trim() === compagnia) {
        form.elements.fornitoreMonte.value = "";
      }
      segnaVuoti(form);
      aggiornaCollaboratore();
    }

    var persone = payload.produttori || [];
    var produttori = persone.map(function (persona) {
      return [persona.id, persona.label];
    });
    var rete = griglia();
    rete.classList.add("scheda-largo");
    var sceltaCollaboratore = scelta("Subagente", "collaboratoreScelta", "", produttori);
    var menuCollaboratore = sceltaCollaboratore.querySelector("select");
    var voceVuota = document.createElement("option");
    voceVuota.value = "";
    voceVuota.hidden = true;
    voceVuota.selected = true;
    menuCollaboratore.insertBefore(voceVuota, menuCollaboratore.firstChild);
    rete.appendChild(campo("Codice subagenzia", "codiceSubagenzia", draft.codiceSubagenzia));
    rete.appendChild(sceltaCollaboratore);
    rete.appendChild(campo("Provvigione subagente %", "aliquotaCollaboratore", ""));
    var aliSubAcc = campo("Provvigione subagente accessorie %", "aliquotaCollaboratoreAccessorie", "");
    aliSubAcc.className = "solo-auto";
    rete.appendChild(aliSubAcc);
    var luogoIncasso = scelta("Incasso del premio", "luogoIncasso", "", [["", ""], ["mandante", "Al mandante"], ["agenzia", "In agenzia"], ["collaboratore", "Al collaboratore"]]);
    rete.appendChild(luogoIncasso);
    legame.appendChild(rete);
    form.appendChild(schedaBlocco("Legame", [legame]));
    form.elements.canale.addEventListener("change", aggiornaMandato);
    aggiornaMandato();
    if (collaborazione.quietanza) collaborazione.quietanza.hidden = true;
    if (riconosciuto && riconosciuto.rui && canaleEsterno(form.elements.canale.value)) {
      if (collaborazione.proteggi) collaborazione.proteggi(riconosciuto.rui, 1800);
      else if (collaborazione.blocca) collaborazione.blocca(true);
      collaborazione.input.value = riconosciuto.rui || "";
      collaborazione.stato("trovato", "Intermediario trovato: " + etichettaIntermediario(riconosciuto), riconosciuto);
      form.elements.fornitoreMonte.value = etichettaIntermediario(riconosciuto);
    } else if (!agenziaNostra(draft) && String(draft.agenziaEmittente || "").trim() && String(draft.indirizzoAgenzia || "").trim()) {
      collaborazione.stato("ricerca", "Sto cercando l'intermediario stampato nel registro RUI…");
      cercaIntermediarioStampato(draft, function (trovato, errore) {
        if (!canaleEsterno(form.elements.canale.value)) {
          if (!collaborazione.input.value.trim()) collaborazione.stato("vuoto", "");
          return;
        }
        if (!trovato || !trovato.rui) {
          if (collaborazione.input.value.trim()) return;
          if (collaborazione.sbloccaModifica) collaborazione.sbloccaModifica();
          collaborazione.stato("errore", errore || "Intermediario non trovato automaticamente. Digita il codice RUI.");
          return;
        }
        if (intermediarioNostro(trovato)) {
          form.elements.canale.value = "mandato_diretto";
          aggiornaMandato();
          return;
        }
        form.elements.canale.value = trovato.canale || "altra_agenzia";
        if (collaborazione.proteggi) collaborazione.proteggi(trovato.rui, 1800);
        else if (collaborazione.blocca) collaborazione.blocca(true);
        collaborazione.input.value = trovato.rui || "";
        collaborazione.stato("trovato", "Intermediario trovato: " + etichettaIntermediario(trovato), trovato);
        form.elements.fornitoreMonte.value = etichettaIntermediario(trovato);
        segnaVuoti(form);
      });
    }
    if (!persone.length) menuCollaboratore.disabled = true;

    var legami = (payload.codici && payload.codici.legami) || [];
    var codiceSub = form.elements.codiceSubagenzia;
    var bloccoCollaboratore = false;
    function normalizzaCodice(valore) {
      return String(valore || "").toUpperCase().replace(/[^0-9A-Z]/g, "");
    }
    function idLegame(item) {
      return item.collaboratoreReteId ? "rete:" + item.collaboratoreReteId : (item.collaboratoreId || "");
    }
    function legameDelCodice(codice) {
      var chiave = normalizzaCodice(codice);
      var trovato = null;
      legami.forEach(function (item) {
        if (normalizzaCodice(item.codice) === chiave) trovato = item;
      });
      return trovato;
    }
    function legamiDellaPersona(valore, etichetta) {
      var nome = String(etichetta || "").split(" · ")[0].trim().toLowerCase();
      var trovati = [];
      legami.forEach(function (item) {
        var id = idLegame(item);
        var denominazione = String(item.denominazione || "").trim().toLowerCase();
        if ((valore && id && id === valore) || (nome && denominazione === nome)) trovati.push(item);
      });
      return trovati;
    }
    function selezionaVoce(id, denominazione) {
      if (menuCollaboratore.disabled) return false;
      if (id && menuCollaboratore.querySelector('option[value="' + id.replace(/"/g, "") + '"]')) {
        menuCollaboratore.value = id;
        return true;
      }
      var nome = String(denominazione || "").trim().toLowerCase();
      if (!nome) return false;
      var trovato = false;
      Array.prototype.forEach.call(menuCollaboratore.options, function (opzione) {
        if (opzione.textContent.split(" · ")[0].trim().toLowerCase() === nome) {
          menuCollaboratore.value = opzione.value;
          trovato = true;
        }
      });
      return trovato;
    }
    function applicaLegame(codice) {
      var trovato = legameDelCodice(codice);
      if (!trovato) return;
      selezionaVoce(idLegame(trovato), trovato.denominazione);
      if (trovato.luogoIncasso && form.elements.luogoIncasso && !form.elements.luogoIncasso.value) {
        form.elements.luogoIncasso.value = trovato.luogoIncasso;
      }
    }
    var codiceStampato = draft.codiceSubagenzia || "";
    segnoCollaboratore.addEventListener("change", function () {
      if (bloccoCollaboratore) return;
      bloccoCollaboratore = true;
      if (!segnoCollaboratore.checked) {
        menuCollaboratore.value = "";
        codiceSub.value = "";
        form.elements.luogoIncasso.value = "";
      } else {
        if (!codiceSub.value && codiceStampato && !sedeDiretta(codiceStampato)) codiceSub.value = codiceStampato;
        if (sedeDiretta(codiceSub.value)) codiceSub.value = "";
        if (codiceSub.value) applicaLegame(codiceSub.value);
      }
      bloccoCollaboratore = false;
      aggiornaCollaboratore();
    });
    codiceSub.addEventListener("input", function () {
      if (bloccoCollaboratore || !segnoCollaboratore.checked) return;
      bloccoCollaboratore = true;
      var chiave = normalizzaCodice(codiceSub.value);
      if (!chiave) {
        menuCollaboratore.value = "";
      } else {
        var trovato = legameDelCodice(codiceSub.value);
        if (trovato) selezionaVoce(idLegame(trovato), trovato.denominazione);
      }
      bloccoCollaboratore = false;
      aggiornaCollaboratore();
    });
    menuCollaboratore.addEventListener("change", function () {
      if (bloccoCollaboratore) return;
      bloccoCollaboratore = true;
      var valore = menuCollaboratore.value;
      codiceSub.value = "";
      if (!valore) {
        bloccoCollaboratore = false;
        aggiornaCollaboratore();
        return;
      }
      var etichetta = menuCollaboratore.selectedOptions[0] ? menuCollaboratore.selectedOptions[0].textContent : "";
      var dellaPersona = legamiDellaPersona(valore, etichetta);
      var ricordato = dellaPersona[0];
      if (ricordato && ricordato.luogoIncasso && form.elements.luogoIncasso && !form.elements.luogoIncasso.value) {
        form.elements.luogoIncasso.value = ricordato.luogoIncasso;
      }
      bloccoCollaboratore = false;
      aggiornaCollaboratore();
    });
    function tassiAttuali() {
      var dalCodice = legameDelCodice(codiceSub.value);
      if (dalCodice && dalCodice.percentuale != null && dalCodice.percentuale !== "") return dalCodice;
      var voceScelta = menuCollaboratore.value;
      var trovato = null;
      if (!voceScelta) return null;
      legami.forEach(function (item) {
        if (idLegame(item) === voceScelta && item.percentuale != null && item.percentuale !== "") trovato = item;
      });
      return trovato;
    }
    function scriviTassi(tassi) {
      if (!tassi || !form.elements.aliquotaCollaboratore) return;
      form.elements.aliquotaCollaboratore.value = String(tassi.percentuale).replace(".", ",");
      if (form.elements.aliquotaCollaboratoreAccessorie) {
        var accessoriaNota = tassi.percentualeAccessorie != null && tassi.percentualeAccessorie !== "" ? tassi.percentualeAccessorie : tassi.percentuale;
        form.elements.aliquotaCollaboratoreAccessorie.value = String(accessoriaNota).replace(".", ",");
      }
    }
    function aggiornaCollaboratore() {
      var acceso = segnoCollaboratore.checked;
      rete.hidden = !acceso;
      var tassi = acceso ? tassiAttuali() : null;
      if (tassi) scriviTassi(tassi);
      var campoSub = form.elements.aliquotaCollaboratore.closest("label");
      var campoSubAcc = form.elements.aliquotaCollaboratoreAccessorie.closest("label");
      if (campoSub) campoSub.hidden = !acceso || Boolean(tassi);
      if (campoSubAcc) campoSubAcc.hidden = !acceso || Boolean(tassi) || !autoRamo(form.elements.ramo.value);
      if (typeof aggiornaPreventivoIncasso === "function") aggiornaPreventivoIncasso();
    }
    menuCollaboratore.addEventListener("change", aggiornaCollaboratore);
    aggiornaCollaboratore();

    var incasso = griglia();
    var segnoRateizzata = document.createElement("label");
    segnoRateizzata.className = "scheda-check";
    var spuntaRateizzata = document.createElement("input");
    spuntaRateizzata.type = "checkbox";
    spuntaRateizzata.name = "presenzaRateizzata";
    segnoRateizzata.appendChild(spuntaRateizzata);
    segnoRateizzata.appendChild(document.createTextNode("Polizza rateizzata"));
    var rateizzataValore = document.createElement("input");
    rateizzataValore.type = "hidden";
    rateizzataValore.name = "rateizzata";
    var dataLetta = /^\d{4}-\d{2}-\d{2}$/.test(draft.dataIncasso || "");
    var incassare = draft.modalitaPagamento || dataLetta ? "si" : "no";
    var domandaIncasso = scelta("Incassare la polizza?", "incassare", incassare, [["si", "Sì"], ["no", "No"]]);
    var testoDomanda = domandaIncasso.firstChild;
    tastiSiNo(domandaIncasso.querySelector("select"));
    var dataIncasso = campo("Data incasso", "dataIncasso", draft.dataIncasso, "date");
    var modalitaOpzioni = [["", "Scegli la modalità"]].concat(PAGAMENTI);
    var modalitaPagamento = scelta("Modalità", "modalita", draft.modalitaPagamento || "", modalitaOpzioni);
    var modalitaPrima = scelta("Modalità prima rata", "modalitaPrimaRata", "", [["", "Scegli la modalità"]].concat(PRIMA_RATA));
    modalitaPagamento.querySelector("option").disabled = true;
    modalitaPrima.querySelector("option").disabled = true;
    var importoPrima = campo("Importo prima rata", "importoPrimaRata", denaro(draft.importoRata));
    var totaleRata = campo("Totale rata lordo", "importoQuietanza", denaro(draft.importoRata));
    incasso.appendChild(segnoRateizzata);
    incasso.appendChild(domandaIncasso);
    incasso.appendChild(dataIncasso);
    incasso.appendChild(modalitaPagamento);
    incasso.appendChild(modalitaPrima);
    incasso.appendChild(importoPrima);
    incasso.appendChild(totaleRata);
    var notaForma = document.createElement("p");
    notaForma.className = "scheda-lettura scheda-largo";
    notaForma.hidden = true;
    var notaCassa = document.createElement("p");
    notaCassa.className = "scheda-lettura scheda-largo";
    var boxProvvigione = document.createElement("div");
    boxProvvigione.className = "scheda-preventivo scheda-largo";
    boxProvvigione.setAttribute("aria-live", "polite");
    var bloccoIncasso = schedaBlocco("Incasso", [incasso, notaForma, notaCassa, boxProvvigione]);
    bloccoIncasso.appendChild(rateizzataValore);
    form.appendChild(bloccoIncasso);
    function aggiornaPreventivoIncasso() {
      var prev = calcolaPreventivo(form);
      boxProvvigione.textContent = "";
      boxProvvigione.appendChild(vocePreventivo("Provvigione intermediario a monte:", prev.compagnia));
      if (prev.sub) {
        boxProvvigione.appendChild(vocePreventivo("Provvigione intermediario a valle:", prev.sub));
      } else if (form.elements.presenzaCollaboratore && form.elements.presenzaCollaboratore.checked) {
        var attesa = document.createElement("p");
        attesa.className = "scheda-lettura";
        attesa.textContent = "Indica l'aliquota del subagente per calcolare la quota a valle.";
        boxProvvigione.appendChild(attesa);
      }
    }
    function aggiornaIncasso() {
      var rateizzata = form.elements.rateizzata.value === "si";
      var incassa = form.elements.incassare.value === "si";
      testoDomanda.nodeValue = rateizzata ? "Incasso prima rata in agenzia?" : "Incassare la polizza?";
      var diretto = form.elements.modalita.value === "pagamento_diretto";
      var primaDiretta = form.elements.modalitaPrimaRata.value === "pagamento_diretto";
      dataIncasso.hidden = !incassa;
      modalitaPagamento.hidden = !incassa || rateizzata;
      var mancaForma = incassa && !draft.modalitaPagamento && !(rateizzata ? form.elements.modalitaPrimaRata.value : form.elements.modalita.value);
      notaForma.hidden = !mancaForma;
      notaForma.textContent = mancaForma ? "Sulla quietanza non figura nessuna forma di pagamento." : "";
      var mostraRata = rateizzata && incassa;
      modalitaPrima.hidden = !mostraRata;
      importoPrima.hidden = !mostraRata || primaDiretta;
      totaleRata.hidden = rateizzata || !mostraRata;
      if (incassa && ((rateizzata && primaDiretta) || (!rateizzata && diretto))) {
        notaCassa.textContent = "";
        aggiornaPreventivoIncasso();
        return;
      }
      if (!rateizzata) {
        notaCassa.textContent = "";
        aggiornaPreventivoIncasso();
        return;
      }
      notaCassa.textContent = incassa
        ? "In cassa entra l'importo della prima rata pagata in agenzia. La provvigione è calcolata subito sull'intero premio annuo."
        : "Nessun importo entra in cassa: il premio annuo resta non contabilizzato. La provvigione annua è calcolata subito sull'intero premio.";
      aggiornaPreventivoIncasso();
    }
    spuntaRateizzata.addEventListener("change", function () {
      rateizzataValore.value = spuntaRateizzata.checked ? "si" : "";
      aggiornaIncasso();
    });
    form.elements.rateizzata.addEventListener("change", aggiornaIncasso);
    form.elements.incassare.addEventListener("change", aggiornaIncasso);
    form.elements.modalita.addEventListener("change", aggiornaIncasso);
    form.elements.modalitaPrimaRata.addEventListener("change", aggiornaIncasso);
    form.elements.frazionamento.addEventListener("change", function () {
      if (form.elements.frazionamento.value === "mensile" && !form.elements.rateizzata.value) {
        form.elements.rateizzata.value = "si";
        spuntaRateizzata.checked = true;
      }
      aggiornaIncasso();
    });
    if (draft.frazionamento === "mensile") {
      form.elements.rateizzata.value = "si";
      spuntaRateizzata.checked = true;
    }
    [
      "premioNetto", "premioNettoRca", "premioNettoAccessorie", "premioLordo",
      "aliquota", "aliquotaRca", "aliquotaAccessorie",
      "aliquotaCollaboratore", "aliquotaCollaboratoreAccessorie",
    ].forEach(function (nome) {
      var el = form.elements[nome];
      if (!el) return;
      el.addEventListener("input", aggiornaPreventivoIncasso);
      el.addEventListener("change", aggiornaPreventivoIncasso);
    });
    if (form.elements.presenzaCollaboratore) {
      form.elements.presenzaCollaboratore.addEventListener("change", aggiornaPreventivoIncasso);
    }
    aggiornaIncasso();

    var note = griglia();
    var noteCampo = campo("Note", "note", draft.note);
    noteCampo.className = "scheda-largo";
    note.appendChild(noteCampo);
    form.appendChild(schedaBlocco("Note", [note]));

    function aggiorna() {
      var ramoValore = form.elements.ramo.value;
      var mostraAuto = autoRamo(ramoValore);
      form.querySelectorAll(".solo-auto").forEach(function (nodo) {
        if (nodo.dataset.memorizzata) return;
        nodo.hidden = !mostraAuto;
      });
      form.querySelectorAll(".solo-altri").forEach(function (nodo) {
        if (nodo.dataset.memorizzata) return;
        nodo.hidden = mostraAuto;
      });
      aggiornaCollaboratore();
    }
    ramoCampo.querySelector("input").addEventListener("input", aggiorna);
    aggiorna();

    stato.form = form;
    stato.avviso = avviso;
    form.appendChild(azioni(stato, stato.annulla));
    var chiaviConfronto = ["compagnia", "prodotto", "ramo", "targa", "numeroPolizza", "contraente", "codiceFiscale", "frazionamento", "decorrenza", "prossimaScadenza", "scadenza", "premioNetto", "premioNettoRca", "premioNettoAccessorie", "imposte", "contributoSsn", "premioLordo", "decorrenzaOriginaria", "codiceModelloCga", "note"];
    var letturaIniziale = {};
    chiaviConfronto.forEach(function (nome) {
      var elemento = form.elements[nome];
      letturaIniziale[nome] = elemento ? elemento.value.trim() : testo(draft[nome]);
    });
    form.addEventListener("submit", function (event) {
      event.preventDefault();
      event.stopPropagation();
      confermaRamo();
      var body = new FormData();
      body.set("file", file);
      body.set("tipo", "polizza");
      body.set("ruoloDocumento", payload.rinnovo ? "quietanza" : "schema");
      if (window.__brokeraiCondizioniFile) body.set("fileCondizioni", window.__brokeraiCondizioniFile);
      if (window.__brokeraiQuietanzaFile) body.set("fileQuietanza", window.__brokeraiQuietanzaFile);
      (window.__brokeraiSorgenti || []).forEach(function (sorgente) { body.append("sorgente", sorgente); });
      ["compagnia", "prodotto", "ramo", "targa", "numeroPolizza", "contraente", "codiceFiscale", "frazionamento", "decorrenza", "prossimaScadenza", "scadenza", "premioNetto", "premioNettoRca", "premioNettoAccessorie", "imposte", "contributoSsn", "premioLordo", "canale", "fornitoreMonte", "codiceRamo", "codiceAgenzia", "codiceSubagenzia", "codiceModelloCga", "decorrenzaOriginaria", "note", "dataIncasso", "modalita", "modalitaPrimaRata", "importoPrimaRata", "importoQuietanza", "luogoIncasso"].forEach(function (nome) {
        var elemento = form.elements[nome];
        body.set(nome, elemento ? elemento.value.trim() : "");
      });
      var registrato = {};
      chiaviConfronto.forEach(function (nome) { registrato[nome] = String(body.get(nome) || ""); });
      body.set("letto", JSON.stringify(letturaIniziale));
      body.set("registrato", JSON.stringify(registrato));
      var ramoValore = body.get("ramo");
      if (autoRamo(ramoValore)) {
        body.set("aliquotaRca", form.elements.aliquotaRca.value.trim());
        body.set("aliquotaAccessorie", form.elements.aliquotaAccessorie.value.trim());
      } else {
        body.set("aliquota", form.elements.aliquota.value.trim());
      }
      if (canaleEsterno(form.elements.canale.value) && !String(body.get("fornitoreMonte") || "").trim()) {
        avviso.hidden = false;
        avviso.textContent = "Con altro intermediario cerca il codice RUI e attendi il nominativo.";
        mostraErrore(avviso);
        return;
      }
      var rateizzata = form.elements.rateizzata.value === "si";
      var incassa = form.elements.incassare.value === "si";
      body.set("rateizzata", rateizzata ? "si" : "no");
      body.set("incassata", incassa ? "1" : "0");
      if (rateizzata && !form.elements.incassare.value) {
        avviso.hidden = false;
        avviso.textContent = "Indica se la prima rata è stata incassata in agenzia.";
        mostraErrore(avviso);
        return;
      }
      if (incassa && !rateizzata && !body.get("modalita")) {
        avviso.hidden = false;
        avviso.textContent = "Scegli la modalità di pagamento, oppure Altro.";
        mostraErrore(avviso);
        return;
      }
      if (rateizzata && incassa) {
        var primaDiretta = body.get("modalitaPrimaRata") === "pagamento_diretto";
        if (!body.get("dataIncasso") || !body.get("modalitaPrimaRata") || (!primaDiretta && !body.get("importoPrimaRata"))) {
          avviso.hidden = false;
          avviso.textContent = primaDiretta
            ? "Per la prima rata pagata al fornitore a monte indica la data."
            : !body.get("modalitaPrimaRata")
              ? "Scegli la modalità della prima rata, oppure Altro."
              : "Per la prima rata incassata in agenzia servono data, modalità e importo.";
          mostraErrore(avviso);
          return;
        }
        if (primaDiretta) {
          body.set("importoPrimaRata", "");
          body.set("modalita", "pagamento_diretto");
        } else body.set("modalita", "rateale");
      }
      if (rateizzata && !incassa) {
        body.set("dataIncasso", "");
        body.set("modalita", "");
        body.set("modalitaPrimaRata", "");
        body.set("importoPrimaRata", "");
      }
      var codiceCollaboratore = body.get("codiceSubagenzia");
      var diretta = sedeDiretta(codiceCollaboratore);
      var attivo = segnoCollaboratore.checked;
      var voce = attivo ? menuCollaboratore.value : "";
      avviso.hidden = true;
      if (!attivo) {
        if (!diretta) {
          codiceCollaboratore = "";
          body.set("codiceSubagenzia", "");
        }
        body.set("luogoIncasso", "");
        voce = "";
      }
      if (attivo) {
        if (!codiceCollaboratore || diretta || !voce) {
          avviso.hidden = false;
          avviso.textContent = persone.length
            ? "Scegli il subagente e indica il suo codice."
            : "In anagrafica non ci sono subagenti da scegliere.";
          mostraErrore(avviso);
          return;
        }
        if (!body.get("luogoIncasso")) {
          avviso.hidden = false;
          avviso.textContent = "Indica se il premio del subagente è stato pagato al mandante, in agenzia o al collaboratore.";
          mostraErrore(avviso);
          return;
        }
        var campoProvvigione = form.elements.aliquotaCollaboratore.closest("label");
        var chiedeProvvigioneSub = campoProvvigione && !campoProvvigione.hidden;
        if (chiedeProvvigioneSub && (!String(form.elements.aliquotaCollaboratore.value || "").trim() || (autoRamo(ramoValore) && !String(form.elements.aliquotaCollaboratoreAccessorie.value || "").trim()))) {
          avviso.hidden = false;
          avviso.textContent = "Indica la provvigione del subagente.";
          mostraErrore(avviso);
          return;
        }
        body.set("aliquotaCollaboratore", form.elements.aliquotaCollaboratore.value.trim());
        body.set("aliquotaCollaboratoreAccessorie", autoRamo(ramoValore) ? form.elements.aliquotaCollaboratoreAccessorie.value.trim() : form.elements.aliquotaCollaboratore.value.trim());
      }
      if (!attivo || diretta) {
        body.set("collaboratoreId", "");
        body.set("collaboratoreReteId", "");
        body.set("produttoreEsterno", "");
        body.set("diCollaboratore", "0");
        if (!attivo && !diretta) body.set("codiceSubagenzia", "");
      } else if (voce.indexOf("rete:") === 0) {
        body.set("collaboratoreId", "");
        body.set("collaboratoreReteId", voce.slice(5));
        body.set("diCollaboratore", "1");
        body.set("produttoreEsterno", (menuCollaboratore.selectedOptions[0].textContent || "").split(" · ")[0]);
      } else {
        body.set("collaboratoreId", voce);
        body.set("collaboratoreReteId", "");
        body.set("diCollaboratore", "1");
        body.set("produttoreEsterno", (menuCollaboratore.selectedOptions[0].textContent || "").split(" · ")[0]);
      }
      body.set("confermaDuplicato", stato.forzaDuplicato ? "1" : "0");
      var voci = riepilogoModulo(form);
      var prev = calcolaPreventivo(form);
      if (prev.compagnia) voci.push(["Provvigione a monte", prev.compagnia]);
      if (prev.sub) voci.push(["Provvigione a valle", prev.sub]);
      stato.riepilogo = voci;
      mostraEsito("Sto registrando la polizza", [], "Può richiedere qualche secondo.");
      invia(body, stato);
    });
    fermaInvio(form, confermaRamo);
    return form;
  }

  function schedaSemplice(file, tipo, campi) {
    var form = document.createElement("form");
    form.className = "scheda-dati";
    var heading = document.createElement("h2");
    heading.textContent = "Dati da confermare";
    form.appendChild(heading);
    var avviso = erroreBox();
    form.appendChild(avviso);
    var box = griglia();
    campi.forEach(function (item) {
      box.appendChild(item[2] ? campo(item[0], item[1], item[3], item[2]) : campo(item[0], item[1], item[3]));
    });
    form.appendChild(box);
    var stato = { avviso: avviso, forzaDuplicato: false, annulla: null, bottone: null };
    form.appendChild(azioni(stato, function () {}));
    fermaInvio(form);
    form.addEventListener("submit", function (event) {
      event.preventDefault();
      event.stopPropagation();
      var body = new FormData();
      body.set("file", file);
      body.set("tipo", tipo);
      campi.forEach(function (item) {
        body.set(item[1], form.elements[item[1]].value.trim());
      });
      invia(body, stato);
    });
    return { form: form, stato: stato, avviso: avviso };
  }

  function nascosto(nodo) {
    while (nodo) {
      if (nodo.hidden) return true;
      nodo = nodo.parentElement;
    }
    return false;
  }

  function testoCampo(elemento) {
    if (!elemento || elemento.disabled) return "";
    if (elemento.tagName === "SELECT") {
      var sceltaFatta = elemento.selectedOptions && elemento.selectedOptions[0];
      if (!sceltaFatta || sceltaFatta.hidden || !sceltaFatta.value) return "";
      return sceltaFatta.textContent.trim();
    }
    var valore = String(elemento.value || "").trim();
    if (elemento.type === "date" && /^\d{4}-\d{2}-\d{2}$/.test(valore)) {
      var parti = valore.split("-");
      return parti[2] + "/" + parti[1] + "/" + parti[0];
    }
    return valore;
  }

  function riepilogoModulo(form) {
    var voci = [];
    Array.prototype.forEach.call(form.querySelectorAll("label"), function (label) {
      if (nascosto(label)) return;
      var campoModulo = label.querySelector("input, select, textarea");
      if (!campoModulo || campoModulo.type === "hidden" || campoModulo.type === "file" || campoModulo.type === "button" || campoModulo.type === "submit") return;
      var etichetta = "";
      Array.prototype.forEach.call(label.childNodes, function (nodo) {
        if (nodo.nodeType === 3) etichetta += nodo.textContent;
      });
      etichetta = etichetta.replace(/\s+/g, " ").trim();
      if (!etichetta) return;
      var valore = campoModulo.type === "checkbox" ? (campoModulo.checked ? "Sì" : "No") : testoCampo(campoModulo);
      if (!valore) return;
      voci.push([etichetta, valore]);
    });
    return voci;
  }

  function fermaInvio(form, prepara) {
    form.addEventListener("keydown", function (evento) {
      if (evento.key !== "Enter" || evento.repeat || evento.isComposing) return;
      var nodo = evento.target;
      if (!nodo || !form.contains(nodo) || nodo.tagName === "BUTTON" || nodo.tagName === "A" || nodo.tagName === "TEXTAREA") return;
      evento.preventDefault();
      evento.stopPropagation();
      if (prepara) prepara();
    }, true);
  }

  function chiudiEsito() {
    var layer = document.getElementById("scheda-esito");
    if (layer) layer.remove();
  }

  function mostraEsito(titolo, voci, nota, poi) {
    chiudiEsito();
    var layer = document.createElement("div");
    layer.id = "scheda-esito";
    layer.className = poi ? "scheda-esito" : "scheda-esito scheda-esito-attesa";
    layer.setAttribute("role", "dialog");
    layer.setAttribute("aria-modal", "true");
    var card = document.createElement("div");
    card.className = "scheda-esito-card";
    if (!poi) {
      var anello = document.createElement("div");
      anello.className = "scheda-esito-anello";
      anello.setAttribute("aria-hidden", "true");
      card.appendChild(anello);
    }
    var heading = document.createElement("h2");
    heading.textContent = titolo;
    card.appendChild(heading);
    var corpo = document.createElement("div");
    corpo.className = "scheda-esito-corpo";
    if (voci && voci.length) {
      var griglia = null;
      function apriGriglia() {
        if (griglia) return griglia;
        griglia = document.createElement("div");
        griglia.className = "scheda-esito-griglia";
        return griglia;
      }
      function chiudiGriglia(contenitore) {
        if (!griglia) return;
        contenitore.appendChild(griglia);
        griglia = null;
      }
      var sezioneCorrente = null;
      voci.forEach(function (voce) {
        if (voce[0] === "__sez__") {
          chiudiGriglia(sezioneCorrente || corpo);
          sezioneCorrente = document.createElement("div");
          sezioneCorrente.className = "scheda-esito-sezione";
          var titoloSez = document.createElement("p");
          titoloSez.className = "scheda-esito-sezione-titolo";
          titoloSez.textContent = voce[1];
          sezioneCorrente.appendChild(titoloSez);
          corpo.appendChild(sezioneCorrente);
          return;
        }
        var riquadro = document.createElement("div");
        riquadro.className = voce[0] === "Note" ? "scheda-esito-voce scheda-esito-largo" : "scheda-esito-voce";
        var termine = document.createElement("span");
        termine.textContent = voce[0];
        var dato = document.createElement("strong");
        dato.textContent = voce[1];
        riquadro.appendChild(termine);
        riquadro.appendChild(dato);
        apriGriglia().appendChild(riquadro);
      });
      chiudiGriglia(sezioneCorrente || corpo);
    }
    if (nota) {
      var testo = document.createElement("p");
      testo.className = "scheda-esito-nota";
      testo.textContent = nota;
      corpo.appendChild(testo);
    }
    card.appendChild(corpo);
    var continua = null;
    if (poi) {
      var azioni = document.createElement("div");
      azioni.className = "scheda-esito-azioni";
      continua = document.createElement("button");
      continua.type = "button";
      continua.className = "scheda-salva";
      continua.textContent = "Esci";
      var chiuso = false;
      function esci() {
        if (chiuso) return;
        chiuso = true;
        document.removeEventListener("keydown", suInvio);
        chiudiEsito();
        poi();
      }
      function suInvio(evento) {
        if (evento.key !== "Enter" || evento.repeat) return;
        evento.preventDefault();
        esci();
      }
      continua.addEventListener("click", esci);
      document.addEventListener("keydown", suInvio);
      azioni.appendChild(continua);
      card.appendChild(azioni);
    }
    layer.appendChild(card);
    aggiungiNodo.call(document.documentElement, layer);
    if (continua) continua.focus();
    return layer;
  }

  function conservaEsito(titolo, voci, nota) {
    try {
      sessionStorage.setItem("brokerai-esito", JSON.stringify({ titolo: titolo, voci: voci || [], nota: nota || "" }));
      sessionStorage.removeItem("brokerai-fase");
    } catch (e) {}
  }

  function esciDaEsito() {
    try { sessionStorage.removeItem("brokerai-esito"); } catch (e) {}
    location.reload();
  }

  function invia(body, stato) {
    if (stato.salvataggio) return;
    stato.salvataggio = true;
    try { sessionStorage.setItem("brokerai-fase", "salvataggio"); } catch (e) {}
    stato.avviso.hidden = true;
    if (stato.bottone) stato.bottone.disabled = true;
    fetch("/api/conferma-documento", { method: "POST", body: body, credentials: "same-origin" })
      .then(function (response) { return response.json(); })
      .then(function (result) {
        if (result && result.ok) {
          stato.completato(result.message);
          return;
        }
        stato.salvataggio = false;
        try { sessionStorage.removeItem("brokerai-fase"); } catch (e) {}
        if (stato.bottone) stato.bottone.disabled = false;
        chiudiEsito();
        stato.avviso.hidden = false;
        stato.avviso.textContent = (result && result.error) || "Salvataggio non riuscito.";
        if (result && (result.code === "duplicate_open" || result.code === "duplicate_paid")) {
          stato.forzaDuplicato = true;
          if (stato.bottone) stato.bottone.textContent = "Salva comunque";
        }
      })
      .catch(function () {
        stato.salvataggio = false;
        try { sessionStorage.removeItem("brokerai-fase"); } catch (e) {}
        chiudiEsito();
        if (stato.bottone) stato.bottone.disabled = false;
        stato.avviso.hidden = false;
        stato.avviso.textContent = "Salvataggio non riuscito. Riprova.";
      });
  }

  function preferenza(nome) {
    try { return sessionStorage.getItem(nome) === "1"; } catch (e) { return false; }
  }

  function piegaSede(value) {
    return String(value || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
  }

  function paroleDenominazione(testo) {
    var ignora = { agenzia: 1, agenzie: 1, broker: 1, sas: 1, srl: 1, snc: 1, spa: 1, di: 1, del: 1, della: 1, assicurazioni: 1, assicurazione: 1 };
    return piegaSede(testo).split(" ").filter(function (token) { return token.length >= 4 && !ignora[token]; });
  }

  function denominazioniCoincidono(sinistra, destra) {
    var a = piegaSede(sinistra);
    var b = piegaSede(destra);
    if (!a || !b) return false;
    if (a === b || a.indexOf(b) >= 0 || b.indexOf(a) >= 0) return true;
    var pa = paroleDenominazione(sinistra);
    var pb = paroleDenominazione(destra);
    if (!pa.length || !pb.length) return false;
    var brevi = pa.length <= pb.length ? pa : pb;
    var lunghe = pa.length <= pb.length ? pb : pa;
    return brevi.every(function (token) { return lunghe.indexOf(token) >= 0; });
  }

  function agenziaStampata(draft) {
    var nodo = document.getElementById("contesto-agenzia");
    if (!nodo || !nodo.dataset.sede) return false;
    var sede;
    try { sede = JSON.parse(nodo.dataset.sede); } catch (e) { return false; }
    if (!sede || !sede.denominazione) return false;
    return denominazioniCoincidono(draft.agenziaEmittente, sede.denominazione);
  }

  function agenziaNostra(draft) {
    if (draft && draft.forzaNostra) return true;
    if (preferenza("brokerai-mandato-diretto")) return true;
    return agenziaStampata(draft);
  }

  function leggiSede() {
    var nodo = document.getElementById("contesto-agenzia");
    if (!nodo || !nodo.dataset.sede) return null;
    try { return JSON.parse(nodo.dataset.sede); } catch (e) { return null; }
  }

  function canaleEsterno(valore) {
    return valore === "altra_agenzia" || valore === "altro_broker";
  }

  function canaleDaSezione(sezione, rui) {
    var lettera = String(sezione || rui || "").trim().charAt(0).toUpperCase();
    return lettera === "B" ? "altro_broker" : "altra_agenzia";
  }

  function etichettaIntermediario(persona) {
    if (!persona) return "";
    return persona.denominazione + (persona.rui ? " · " + persona.rui : "");
  }

  function intermediarioNostro(trovato) {
    var sede = leggiSede();
    if (!sede || !trovato) return false;
    if (denominazioniCoincidono(trovato.denominazione, sede.denominazione)) return true;
    var capNostro = String(sede.cap || "").replace(/\D/g, "");
    var capTrovato = String(trovato.cap || "").replace(/\D/g, "");
    if (!capNostro || capNostro !== capTrovato) return false;
    return denominazioniCoincidono(sede.indirizzo || "", trovato.indirizzo || "");
  }

  function subDaChiedere(draft, payload) {
    var codice = String(draft.codiceSubagenzia || "").replace(/[^0-9A-Za-z]/g, "");
    if (!codice || sedeDiretta(codice)) return "";
    var sub = payload.codici && payload.codici.subagenzia;
    if (sub && sub.known && (sub.collaboratoreId || sub.collaboratoreReteId || sub.denominazione)) return "";
    return codice;
  }

  function mancaLettura(draft) {
    var voci = [
      [draft.compagnia, "la compagnia"],
      [draft.numeroPolizza, "il numero di polizza"],
      [draft.contraente, "il contraente"],
      [draft.codiceFiscale, "il codice fiscale o la partita IVA"],
      [draft.frazionamento, "il frazionamento"],
      [draft.decorrenza, "la decorrenza"],
      [draft.prossimaScadenza, "la prossima scadenza"],
      [draft.scadenza, "la scadenza"],
    ];
    for (var i = 0; i < voci.length; i += 1) {
      if (!String(voci[i][0] || "").trim()) return voci[i][1];
    }
    if (!draft.premioLordo) return "il premio lordo";
    return "";
  }

  function cercaRui(codice, poi) {
    fetch("/api/rui-lookup?rui=" + encodeURIComponent(String(codice || "").trim()), { credentials: "same-origin" })
      .then(function (response) {
        return response.json().then(function (corpo) { return { ok: response.ok, corpo: corpo }; });
      })
      .then(function (esito) {
        if (!esito.ok || !esito.corpo || !esito.corpo.denominazione) {
          poi(null, (esito.corpo && esito.corpo.error) || "Nessun intermediario con questo RUI.");
          return;
        }
        var rui = esito.corpo.rui || String(codice || "").trim().toUpperCase();
        poi({
          denominazione: esito.corpo.denominazione,
          rui: rui,
          sezione: esito.corpo.sezione || "",
          canale: esito.corpo.canale || canaleDaSezione(esito.corpo.sezione, rui),
        }, "");
      })
      .catch(function () { poi(null, "Il registro RUI non è raggiungibile. Riprova tra poco."); });
  }

  function cercaIntermediarioStampato(draft, poi) {
    var denominazione = String((draft && draft.agenziaEmittente) || "").trim();
    var indirizzo = String((draft && draft.indirizzoAgenzia) || "").trim();
    if (!denominazione || !indirizzo) {
      poi(null, "Mancano denominazione o indirizzo agenzia sulla quietanza.");
      return;
    }
    var url = "/api/rui-lookup?denominazione=" + encodeURIComponent(denominazione) + "&indirizzo=" + encodeURIComponent(indirizzo);
    var tentativi = 0;
    function esegui() {
      tentativi += 1;
      var controllo = new AbortController();
      var scaduto = window.setTimeout(function () { controllo.abort(); }, 22000);
      fetch(url, { credentials: "same-origin", signal: controllo.signal })
        .then(function (response) {
          return response.json().then(function (corpo) { return { ok: response.ok, corpo: corpo }; });
        })
        .then(function (esito) {
          window.clearTimeout(scaduto);
          if (esito.ok && esito.corpo && esito.corpo.rui) {
            poi(esito.corpo, "");
            return;
          }
          if (tentativi < 2) {
            window.setTimeout(esegui, 700);
            return;
          }
          poi(
            null,
            "Non ho trovato un RUI univoco per «" + denominazione + "». Digita il codice RUI stampato in quietanza.",
          );
        })
        .catch(function () {
          window.clearTimeout(scaduto);
          if (tentativi < 2) {
            window.setTimeout(esegui, 700);
            return;
          }
          poi(null, "Ricerca RUI interrotta o non raggiungibile. Digita il codice RUI.");
        });
    }
    esegui();
  }

  function cellaRui(onTrovato, titoloSezione, onDisattiva) {
    var box = document.createElement("div");
    box.className = "rui-cella";
    box.style.display = "flex";
    box.style.flexDirection = "column";
    box.style.gap = "10px";
    box.style.padding = "14px";
    box.style.borderRadius = "16px";
    box.style.background = "#f7f4ee";
    box.style.border = "1px solid rgba(20,34,46,.12)";
    var rigaTitolo = document.createElement("div");
    rigaTitolo.className = "rui-cella-titolo";
    var spuntaTitolo = null;
    if (typeof onDisattiva === "function") {
      spuntaTitolo = document.createElement("input");
      spuntaTitolo.type = "checkbox";
      spuntaTitolo.checked = true;
      spuntaTitolo.title = "Disattiva per cambiare tipo di collaborazione";
      spuntaTitolo.addEventListener("change", function () {
        if (spuntaTitolo.checked) return;
        spuntaTitolo.checked = true;
        onDisattiva();
      });
      rigaTitolo.appendChild(spuntaTitolo);
    }
    var titolo = document.createElement("p");
    titolo.style.margin = "0";
    titolo.style.fontFamily = "Georgia, 'Times New Roman', serif";
    titolo.style.fontSize = "17px";
    titolo.style.fontWeight = "400";
    titolo.style.color = "#14222e";
    titolo.style.lineHeight = "1.25";
    titolo.style.whiteSpace = "normal";
    titolo.style.flex = "1 1 auto";
    titolo.textContent = titoloSezione || "Intermediario in collaborazione orizzontale";
    rigaTitolo.appendChild(titolo);
    var quietanza = document.createElement("p");
    quietanza.style.margin = "0";
    quietanza.style.fontSize = "13px";
    quietanza.style.lineHeight = "1.35";
    quietanza.style.color = "#5e584f";
    quietanza.hidden = true;
    var label = document.createElement("label");
    label.style.display = "flex";
    label.style.flexDirection = "column";
    label.style.gap = "6px";
    label.style.fontSize = "13px";
    label.style.fontWeight = "600";
    label.style.color = "#14222e";
    var testoLabel = document.createElement("span");
    testoLabel.textContent = "Codice RUI";
    label.appendChild(testoLabel);
    var input = document.createElement("input");
    input.name = "rui_collab_" + Date.now() + "_" + Math.floor(Math.random() * 1000);
    input.autocomplete = "off";
    input.setAttribute("autocapitalize", "characters");
    input.setAttribute("spellcheck", "false");
    input.setAttribute("data-lpignore", "true");
    input.setAttribute("data-1p-ignore", "true");
    input.placeholder = "es. A000123456";
    input.style.border = "1px solid rgba(20,34,46,.15)";
    input.style.borderRadius = "12px";
    input.style.padding = "11px 12px";
    input.style.fontSize = "15px";
    input.style.fontWeight = "600";
    input.style.letterSpacing = "0.02em";
    input.style.background = "#fff";
    input.style.color = "#14222e";
    input.style.minHeight = "44px";
    label.appendChild(input);
    var esito = document.createElement("p");
    esito.style.margin = "0";
    esito.style.fontSize = "13px";
    esito.style.fontWeight = "600";
    esito.style.lineHeight = "1.35";
    esito.style.color = "#5e584f";
    var extra = document.createElement("div");
    extra.style.display = "flex";
    extra.style.flexDirection = "column";
    extra.style.gap = "10px";
    var timer = 0;
    var richiesta = 0;
    var ultimoTrovato = null;
    var bloccoAutomatico = false;
    var ruiProtetto = "";
    var protezioneTimer = 0;
    function stessoRui(a, b) {
      return String(a || "").trim().toUpperCase().replace(/\s+/g, "") === String(b || "").trim().toUpperCase().replace(/\s+/g, "");
    }
    function stileBase() {
      box.style.background = "#f7f4ee";
      box.style.borderColor = "rgba(20,34,46,.12)";
      input.style.borderColor = "rgba(20,34,46,.15)";
      input.style.background = "#fff";
    }
    function statoCella(tipo, testo, persona) {
      esito.textContent = testo || "";
      if (tipo === "trovato" && persona) ultimoTrovato = persona;
      if (tipo !== "trovato" && tipo !== "ricerca") ultimoTrovato = null;
      stileBase();
      if (tipo === "ricerca") {
        esito.style.color = "#5e584f";
        esito.style.fontWeight = "500";
        return;
      }
      if (tipo === "trovato") {
        esito.style.color = "#14222e";
        esito.style.fontWeight = "600";
        return;
      }
      if (tipo === "errore") {
        esito.style.color = "#8a2b1d";
        esito.style.fontWeight = "600";
        return;
      }
      esito.style.color = "#5e584f";
      esito.style.fontWeight = "500";
    }
    function applicaTrovato(persona) {
      statoCella("trovato", "Intermediario trovato: " + etichettaIntermediario(persona), persona);
      onTrovato(persona);
    }
    function avviaRicerca(valore, subito) {
      if (bloccoAutomatico) return;
      window.clearTimeout(timer);
      var codice = String(valore || "").trim();
      if (codice.length < 4) {
        richiesta += 1;
        ultimoTrovato = null;
        onTrovato(null);
        statoCella("vuoto", "");
        return;
      }
      if (ultimoTrovato && stessoRui(ultimoTrovato.rui, codice)) {
        applicaTrovato(ultimoTrovato);
        return;
      }
      onTrovato(null);
      statoCella("ricerca", "Sto cercando l'intermediario nel registro RUI…");
      var id = ++richiesta;
      function esegui() {
        cercaRui(codice, function (persona, errore) {
          if (id !== richiesta) return;
          if (!stessoRui(input.value, codice)) return;
          if (errore) {
            ultimoTrovato = null;
            statoCella("errore", errore);
            onTrovato(null);
            return;
          }
          applicaTrovato(persona);
        });
      }
      if (subito) esegui();
      else timer = window.setTimeout(esegui, 400);
    }
    input.addEventListener("input", function () {
      if (ruiProtetto && !stessoRui(input.value, ruiProtetto)) {
        input.value = ruiProtetto;
        return;
      }
      avviaRicerca(input.value, false);
    });
    input.addEventListener("blur", function () {
      if (ruiProtetto) {
        input.value = ruiProtetto;
        return;
      }
      avviaRicerca(input.value, true);
    });
    box.appendChild(rigaTitolo);
    box.appendChild(quietanza);
    box.appendChild(label);
    box.appendChild(esito);
    box.appendChild(extra);
    return {
      box: box,
      input: input,
      esito: esito,
      extra: extra,
      quietanza: quietanza,
      titolo: titolo,
      testoLabel: testoLabel,
      spunta: spuntaTitolo,
      setTitolo: function (testo) { titolo.textContent = testo || ""; },
      setEtichettaCampo: function (testo) { testoLabel.textContent = testo || "Codice RUI"; },
      blocca: function (attivo) { bloccoAutomatico = Boolean(attivo); },
      proteggi: function (rui, ms) {
        ruiProtetto = String(rui || "").trim().toUpperCase();
        bloccoAutomatico = true;
        input.readOnly = true;
        window.clearTimeout(protezioneTimer);
        protezioneTimer = window.setTimeout(function () {
          input.readOnly = false;
          ruiProtetto = "";
          bloccoAutomatico = false;
        }, ms || 1600);
      },
      sbloccaModifica: function () {
        window.clearTimeout(protezioneTimer);
        ruiProtetto = "";
        bloccoAutomatico = false;
        input.readOnly = false;
      },
      stato: function (tipo, testo, persona) {
        if (tipo === "trovato") {
          if (persona && persona.rui) {
            input.value = persona.rui;
            ultimoTrovato = {
              denominazione: persona.denominazione || "",
              rui: persona.rui,
              sezione: persona.sezione || "",
              canale: persona.canale || canaleDaSezione(persona.sezione, persona.rui),
            };
          } else {
            var nome = String(testo || "").replace(/^Intermediario trovato:\s*/i, "").trim();
            var rui = input.value.trim().toUpperCase();
            ultimoTrovato = { denominazione: nome.split(" · ")[0] || nome, rui: rui };
            if (nome.indexOf(" · ") >= 0) {
              ultimoTrovato = { denominazione: nome.slice(0, nome.lastIndexOf(" · ")).trim(), rui: nome.slice(nome.lastIndexOf(" · ") + 3).trim() || rui };
            }
          }
          onTrovato(ultimoTrovato);
        }
        statoCella(tipo, testo, tipo === "trovato" ? ultimoTrovato : null);
      },
    };
  }

  function stessoCodiceRui(a, b) {
    return String(a || "").trim().toUpperCase().replace(/\s+/g, "") === String(b || "").trim().toUpperCase().replace(/\s+/g, "");
  }

  function prodottoDallaQuietanza(payload) {
    var draft = (payload && payload.draft) || {};
    var scheda = (payload && payload.diretto) || {};
    return String(scheda.prodotto || draft.prodotto || "").trim();
  }

  function invitaRegistrazioneClassica(file, payload, poi, titolo, messaggio) {
    var avviso = maschera(titolo, messaggio);
    avviso.classList.add("attesa-ferma");
    var card = avviso.querySelector(".attesa-rui-card");
    var scelta = document.createElement("div");
    scelta.className = "attesa-rui-scelta";
    var apriScheda = document.createElement("button");
    apriScheda.type = "button";
    apriScheda.className = "attesa-rui-si";
    apriScheda.textContent = "Registrazione classica";
    var chiudi = document.createElement("button");
    chiudi.type = "button";
    chiudi.className = "attesa-rui-no";
    chiudi.textContent = "Annulla";
    apriScheda.onclick = function () {
      avviso.remove();
      payload.sceltaIncasso = "manuale";
      payload.schedaForzata = true;
      disegna(file, payload, poi, "");
    };
    chiudi.onclick = function () { avviso.remove(); if (poi) poi(); };
    scelta.appendChild(apriScheda);
    scelta.appendChild(chiudi);
    if (card) card.appendChild(scelta);
  }

  function registraDiretto(file, payload, poi) {
    var draft = payload.draft || {};
    var mancante = mancaLettura(draft);
    if (mancante) {
      invitaRegistrazioneClassica(
        file,
        payload,
        poi,
        "Non posso usare la registrazione rapida",
        "Sulla quietanza non leggo " + mancante + ". Procedi con la registrazione classica per completarla.",
      );
      return;
    }
    if (!prodottoDallaQuietanza(payload)) {
      invitaRegistrazioneClassica(
        file,
        payload,
        poi,
        "Prodotto non indicato sulla quietanza",
        "Sulla quietanza non figura la denominazione del prodotto. La provvigione è legata al prodotto: procedi con la registrazione classica.",
      );
      return;
    }
    var scheda = payload.diretto || {};
    var ramoDiretto = scheda.salvato ? (scheda.ramo || "") : "";
    var aliquote = { aliquotaRca: scheda.aliquotaRca, aliquotaAccessorie: scheda.aliquotaAccessorie };
    var chiedeAliquota = aliquote.aliquotaRca === null || aliquote.aliquotaRca === undefined;
    var trovatoStampato = null;
    if (payload.intermediarioTrovato && payload.intermediarioTrovato.rui && !intermediarioNostro(payload.intermediarioTrovato)) {
      trovatoStampato = payload.intermediarioTrovato;
    }
    var agenziaAssente = !String(draft.agenziaEmittente || "").trim();
    // Quietanza senza agenzia o con la propria → diretta; agenzia diversa → altro intermediario.
    var nostra = trovatoStampato ? false : (agenziaAssente || agenziaNostra(draft));
    var codiceLetto = String(draft.codiceSubagenzia || "").replace(/[^0-9A-Za-z]/g, "");
    if (sedeDiretta(codiceLetto)) codiceLetto = "";
    var auto = autoRamo(ramoDiretto);
    var intermediario = trovatoStampato ? etichettaIntermediario(trovatoStampato) : "";
    var canaleCollab = trovatoStampato && trovatoStampato.canale ? trovatoStampato.canale : "altra_agenzia";
    var codiceRuiSalvato = trovatoStampato && trovatoStampato.rui ? trovatoStampato.rui : "";
    var TITOLO_ALTRO = "Emessa da altro intermediario (Sez. A o B) con cui collaboro";
    var TITOLO_DIRETTA = "Collaborazione diretta con la compagnia";
    var layer = maschera("Registrazione rapida", "");
    layer.classList.add("attesa-ferma");
    layer.classList.add("attesa-rui-con-pdf");
    var cardMin = layer.querySelector(".attesa-rui-card");
    if (!cardMin) return;
    cardMin.classList.add("attesa-rui-card-form");
    cardMin.style.textAlign = "left";
    var notaMin = layer.querySelector(".attesa-rui-nota");
    if (notaMin) notaMin.hidden = true;
    var anelloMin = layer.querySelector(".attesa-rui-anello");
    if (anelloMin) anelloMin.hidden = true;
    var anteprimaDoc = anteprima(file);
    var layoutRapido = document.createElement("div");
    layoutRapido.className = "attesa-rui-layout";
    layoutRapido.appendChild(anteprimaDoc.pannello);
    layoutRapido.appendChild(cardMin);
    layer.appendChild(layoutRapido);
    function chiudiRapida() {
      try { URL.revokeObjectURL(anteprimaDoc.url); } catch (e) {}
      layer.remove();
    }
    var modulo = document.createElement("form");
    modulo.className = "attesa-rui-form";
    modulo.noValidate = true;
    var pagataSenzaForma = /^\d{4}-\d{2}-\d{2}$/.test(draft.dataIncasso || "") && !PAGAMENTI.some(function (voce) { return voce[0] === draft.modalitaPagamento; });
    if (pagataSenzaForma) {
      var notaFormaDiretta = document.createElement("p");
      notaFormaDiretta.style.margin = "0";
      notaFormaDiretta.style.color = "#5e584f";
      notaFormaDiretta.style.fontSize = "14px";
      notaFormaDiretta.textContent = "Sulla quietanza non figura nessuna forma di pagamento.";
      modulo.appendChild(notaFormaDiretta);
      var etichettaForma = document.createElement("label");
      etichettaForma.style.display = "flex";
      etichettaForma.style.flexDirection = "column";
      etichettaForma.style.gap = "4px";
      etichettaForma.style.fontSize = "14px";
      etichettaForma.textContent = "Modalità";
      var selectForma = document.createElement("select");
      selectForma.name = "modalita";
      var voceVuota = document.createElement("option");
      voceVuota.value = "";
      voceVuota.disabled = true;
      voceVuota.selected = true;
      voceVuota.textContent = "Scegli la modalità";
      selectForma.appendChild(voceVuota);
      PAGAMENTI.forEach(function (voce) {
        var opzione = document.createElement("option");
        opzione.value = voce[0];
        opzione.textContent = voce[1];
        selectForma.appendChild(opzione);
      });
      etichettaForma.appendChild(selectForma);
      modulo.appendChild(etichettaForma);
    }
    var prodottoIniziale = String((scheda && scheda.prodotto) || draft.prodotto || "").trim();
    var riquadroProdotto = quadranteRapido("Prodotto");
    var campoProdotto = campoAliquota("Denominazione prodotto", "prodottoRapido");
    var inputProdotto = campoProdotto.querySelector("input");
    inputProdotto.type = "text";
    inputProdotto.inputMode = "text";
    inputProdotto.autocomplete = "off";
    inputProdotto.value = prodottoIniziale;
    inputProdotto.placeholder = "Denominazione sul contratto";
    riquadroProdotto.corpo.appendChild(campoProdotto);
    modulo.appendChild(riquadroProdotto.box);
    var ultimoIntermediario = trovatoStampato || null;
    var cella = null;
    var sedeProvvigioni = riquadroProdotto.corpo;
    var ricercaAltroAvviata = false;
    function applicaIntermediarioStampato(trovato, messaggioErrore) {
      if (!cella || nostra) return;
      if (!trovato || !trovato.rui) {
        if (cella.sbloccaModifica) cella.sbloccaModifica();
        cella.stato("errore", messaggioErrore || "Intermediario non trovato automaticamente. Digita il codice RUI.");
        return;
      }
      if (intermediarioNostro(trovato)) {
        if (cella.sbloccaModifica) cella.sbloccaModifica();
        cella.stato("vuoto", "Corrisponde alla tua agenzia: resta in collaborazione diretta, oppure digita un altro RUI.");
        return;
      }
      if (cella.proteggi) cella.proteggi(trovato.rui, 1800);
      else cella.blocca(true);
      cella.input.value = trovato.rui || "";
      codiceRuiSalvato = trovato.rui || "";
      cella.stato("trovato", "Intermediario trovato: " + etichettaIntermediario(trovato), trovato);
      ultimoIntermediario = trovato;
      intermediario = etichettaIntermediario(trovato);
      if (trovato.canale) canaleCollab = trovato.canale;
      ricordaProvvigione(trovato);
    }
    function avviaRicercaAltroSeServe() {
      if (nostra || ricercaAltroAvviata || !cella) return;
      ricercaAltroAvviata = true;
      if (trovatoStampato && trovatoStampato.rui) {
        applicaIntermediarioStampato(trovatoStampato);
      } else if (String(draft.agenziaEmittente || "").trim() && String(draft.indirizzoAgenzia || "").trim()) {
        cella.stato("ricerca", "Sto cercando l'intermediario stampato nel registro RUI…");
        cercaIntermediarioStampato(draft, function (trovato, errore) {
          applicaIntermediarioStampato(trovato, errore);
        });
      }
    }
    function aggiornaModoCollaborazione() {
      if (!cella) return;
      if (cella.spunta) cella.spunta.checked = true;
      sedeProvvigioni = cella.extra;
      if (nostra) {
        if (cella.input.value && !cella.input.readOnly) codiceRuiSalvato = cella.input.value;
        cella.setTitolo(TITOLO_DIRETTA);
        cella.setEtichettaCampo("Compagnia");
        cella.input.value = String(draft.compagnia || "").trim();
        cella.input.placeholder = "Compagnia della polizza";
        cella.input.readOnly = true;
        cella.blocca(true);
        cella.esito.hidden = true;
        cella.esito.textContent = "";
        intermediario = "";
        canaleCollab = "mandato_diretto";
        ultimoIntermediario = null;
        if (chiedeAliquota) creaCampiProvvigione();
      } else {
        if (cella.sbloccaModifica) cella.sbloccaModifica();
        cella.setTitolo(TITOLO_ALTRO);
        cella.setEtichettaCampo("Codice RUI");
        cella.input.readOnly = false;
        cella.input.placeholder = "es. A000123456";
        cella.blocca(false);
        cella.esito.hidden = false;
        cella.input.value = codiceRuiSalvato || "";
        canaleCollab = (ultimoIntermediario && ultimoIntermediario.canale) || (trovatoStampato && trovatoStampato.canale) || "altra_agenzia";
        creaCampiProvvigione();
        if (codiceRuiSalvato) {
          if (trovatoStampato && stessoCodiceRui(trovatoStampato.rui, codiceRuiSalvato)) {
            applicaIntermediarioStampato(trovatoStampato);
          } else if (ultimoIntermediario && stessoCodiceRui(ultimoIntermediario.rui, codiceRuiSalvato)) {
            applicaIntermediarioStampato(ultimoIntermediario);
          }
        }
        avviaRicercaAltroSeServe();
      }
      aggiornaEtichetteProvvigione();
      if (!nostra && ultimoIntermediario) ricordaProvvigione(ultimoIntermediario);
    }
    function stessoCodiceRui(a, b) {
      return String(a || "").trim().toUpperCase().replace(/\s+/g, "") === String(b || "").trim().toUpperCase().replace(/\s+/g, "");
    }
    function aggiornaEtichetteProvvigione() {
      if (!campoProv) return;
      var testo = nostra
        ? (auto ? "Provvigione agenzia RCA %" : "Provvigione agenzia %")
        : (auto ? "Provvigione concordata RCA %" : "Provvigione concordata %");
      var acc = nostra ? "Provvigione agenzia accessorie %" : "Provvigione concordata accessorie %";
      sostituisciTestoLabel(campoProv, testo);
      if (campoProvAcc) sostituisciTestoLabel(campoProvAcc, acc);
    }
    function sostituisciTestoLabel(nodo, testo) {
      if (!nodo) return;
      var figlio = nodo.firstChild;
      while (figlio && figlio.nodeType !== 3 && !(figlio.tagName === "SPAN" || figlio.tagName === "LABEL")) {
        // campoAliquota puts text as first child text of label
        break;
      }
      if (nodo.childNodes.length && nodo.firstChild && nodo.firstChild.nodeType === 3) {
        nodo.firstChild.textContent = testo;
        return;
      }
      // structure: label contains text node then input
      for (var i = 0; i < nodo.childNodes.length; i += 1) {
        if (nodo.childNodes[i].nodeType === 3 && String(nodo.childNodes[i].textContent || "").trim()) {
          nodo.childNodes[i].textContent = testo;
          return;
        }
      }
    }
    var provvigioneRicordata = null;
    var campoProv = null;
    var campoProvAcc = null;
    var notaProv = null;
    function creaCampiProvvigione() {
      if (campoProv) {
        campoProv.hidden = false;
        if (campoProvAcc) campoProvAcc.hidden = false;
        if (notaProv) notaProv.hidden = false;
        return;
      }
      campoProv = campoAliquota(
        nostra
          ? (auto ? "Provvigione agenzia RCA %" : "Provvigione agenzia %")
          : (auto ? "Provvigione concordata RCA %" : "Provvigione concordata %"),
        "aliquota",
      );
      if (auto) {
        campoProvAcc = campoAliquota(
          nostra ? "Provvigione agenzia accessorie %" : "Provvigione concordata accessorie %",
          "aliquotaAccessorie",
        );
      }
      sedeProvvigioni.appendChild(campoProv);
      if (campoProvAcc) sedeProvvigioni.appendChild(campoProvAcc);
    }
    function prodottoRapido() {
      return String(inputProdotto.value || "").trim();
    }
    function mostraCampiProvvigione() {
      provvigioneRicordata = null;
      creaCampiProvvigione();
    }
    function ricordaProvvigione(persona) {
      if (nostra || !persona) return;
      var nome = etichettaIntermediario(persona);
      var prodotto = prodottoRapido();
      if (!nome || !prodotto) {
        mostraCampiProvvigione();
        return;
      }
      var url = "/api/provvigione-collaborazione?compagnia=" + encodeURIComponent(draft.compagnia || "") + "&prodotto=" + encodeURIComponent(prodotto) + "&intermediario=" + encodeURIComponent(nome);
      fetch(url, { credentials: "same-origin" })
        .then(function (response) { return response.json(); })
        .then(function (rate) {
          if (!rate || rate.aliquotaRca === null || rate.aliquotaRca === undefined) {
            mostraCampiProvvigione();
            return;
          }
          if (campoProv) {
            var scritto = campoProv.querySelector("input");
            if (scritto && String(scritto.value || "").trim()) return;
          }
          provvigioneRicordata = rate;
          if (campoProv) campoProv.hidden = true;
          if (campoProvAcc) campoProvAcc.hidden = true;
          if (notaProv) notaProv.hidden = true;
        })
        .catch(function () { mostraCampiProvvigione(); });
    }
    cella = cellaRui(function (trovato) {
      if (nostra) return;
      ultimoIntermediario = trovato || null;
      intermediario = etichettaIntermediario(trovato);
      if (trovato && trovato.rui) codiceRuiSalvato = trovato.rui;
      if (trovato && trovato.canale) canaleCollab = trovato.canale;
      ricordaProvvigione(trovato);
    }, nostra ? TITOLO_DIRETTA : TITOLO_ALTRO, function () {
      nostra = !nostra;
      aggiornaModoCollaborazione();
    });
    if (cella.quietanza) cella.quietanza.hidden = true;
    sedeProvvigioni = cella.extra;
    modulo.appendChild(cella.box);
    aggiornaModoCollaborazione();
    inputProdotto.addEventListener("change", function () {
      var attuale = prodottoRapido();
      if (nostra && (!prodottoIniziale || attuale.toLowerCase() !== prodottoIniziale.toLowerCase())) {
        mostraCampiProvvigione();
      } else if (!nostra) {
        mostraCampiProvvigione();
        if (ultimoIntermediario) ricordaProvvigione(ultimoIntermediario);
      }
    });
    inputProdotto.addEventListener("blur", function () {
      if (!nostra && ultimoIntermediario) ricordaProvvigione(ultimoIntermediario);
    });
    var riquadroSub = quadranteRapido("Subagente");
    var spuntaSub = document.createElement("label");
    spuntaSub.style.display = "flex";
    spuntaSub.style.alignItems = "center";
    spuntaSub.style.gap = "8px";
    spuntaSub.style.fontSize = "14px";
    spuntaSub.style.fontWeight = "600";
    spuntaSub.style.color = "#14222e";
    var subCerto = Boolean(codiceLetto);
    var attivaSub = document.createElement("input");
    attivaSub.type = "checkbox";
    attivaSub.checked = subCerto;
    spuntaSub.appendChild(attivaSub);
    spuntaSub.appendChild(document.createTextNode(subCerto ? "Quietanza con subagente" : "Assegna a un subagente"));
    riquadroSub.corpo.appendChild(spuntaSub);
    var bloccoSub = document.createElement("div");
    bloccoSub.hidden = true;
    bloccoSub.style.display = "flex";
    bloccoSub.style.flexDirection = "column";
    bloccoSub.style.gap = "10px";
    var etichetta = document.createElement("label");
    etichetta.textContent = codiceLetto && !sedeDiretta(codiceLetto) ? "Subagente del codice " + codiceLetto : "Nominativo";
    etichetta.style.display = "flex";
    etichetta.style.flexDirection = "column";
    etichetta.style.gap = "6px";
    etichetta.style.fontSize = "13px";
    etichetta.style.fontWeight = "600";
    etichetta.style.color = "#14222e";
    var menu = document.createElement("select");
    menu.name = "collaboratore";
    menu.style.background = "#fff";
    menu.style.border = "1px solid rgba(20,34,46,.15)";
    menu.style.borderRadius = "12px";
    menu.style.padding = "11px 12px";
    menu.style.fontSize = "15px";
    menu.style.fontWeight = "600";
    menu.style.color = "#14222e";
    menu.style.minHeight = "44px";
    var vuota = document.createElement("option");
    vuota.value = "";
    vuota.textContent = "Scegli il subagente";
    menu.appendChild(vuota);
    (payload.produttori || []).forEach(function (persona) {
      var option = document.createElement("option");
      option.value = persona.id;
      option.textContent = persona.label;
      option.dataset.nominativo = persona.nominativo || persona.label;
      menu.appendChild(option);
    });
    if (!(payload.produttori || []).length) {
      var senza = document.createElement("p");
      senza.textContent = "In anagrafica non ci sono subagenti da scegliere. Inseriscili e poi abbina il codice.";
      senza.style.margin = "8px 0 0";
      senza.style.fontSize = "12px";
      senza.style.color = "#5e584f";
      etichetta.appendChild(senza);
    }
    etichetta.appendChild(menu);
    bloccoSub.appendChild(etichetta);
    var campoCodice = document.createElement("label");
    campoCodice.textContent = "Codice subagenzia";
    campoCodice.style.display = "flex";
    campoCodice.style.flexDirection = "column";
    campoCodice.style.gap = "4px";
    campoCodice.style.fontSize = "13px";
    campoCodice.style.fontWeight = "600";
    campoCodice.style.color = "#14222e";
    var inputCodice = document.createElement("input");
    inputCodice.name = "codiceSubagenziaDiretta";
    inputCodice.value = codiceLetto;
    inputCodice.style.border = "1px solid rgba(20, 34, 46, 0.15)";
    inputCodice.style.borderRadius = "12px";
    inputCodice.style.padding = "10px 12px";
    inputCodice.style.background = "#fff";
    campoCodice.appendChild(inputCodice);
    bloccoSub.appendChild(campoCodice);
    var campoSub = campoAliquota("Provvigione %", "aliquotaCollaboratore");
    var campoSubAcc = auto ? campoAliquota("Provvigione accessorie %", "aliquotaCollaboratoreAccessorie") : null;
    bloccoSub.appendChild(campoSub);
    if (campoSubAcc) bloccoSub.appendChild(campoSubAcc);
    var notaSub = null;
    riquadroSub.corpo.appendChild(bloccoSub);
    modulo.appendChild(riquadroSub.box);
    function legameDiretto(voce) {
      var trovato = null;
      ((payload.codici && payload.codici.legami) || []).forEach(function (item) {
        var id = item.collaboratoreReteId ? "rete:" + item.collaboratoreReteId : (item.collaboratoreId || "");
        if (voce && id === voce) trovato = item;
      });
      return trovato;
    }
    function tassiScelti() {
      var dalCodice = tassiSubagente(payload, inputCodice.value || codiceLetto);
      if (dalCodice) return dalCodice;
      var dellaPersona = legameDiretto(menu.value);
      return dellaPersona && dellaPersona.percentuale != null && dellaPersona.percentuale !== "" ? dellaPersona : null;
    }
    var bloccoSubSync = false;
    function normalizzaCodiceDiretto(valore) {
      return String(valore || "").toUpperCase().replace(/[^0-9A-Z]/g, "");
    }
    function selezionaSubDaCodice(codice) {
      var chiave = normalizzaCodiceDiretto(codice);
      if (!chiave) {
        menu.value = "";
        return;
      }
      ((payload.codici && payload.codici.legami) || []).forEach(function (item) {
        if (normalizzaCodiceDiretto(item.codice) !== chiave) return;
        var id = item.collaboratoreReteId ? "rete:" + item.collaboratoreReteId : (item.collaboratoreId || "");
        if (id && menu.querySelector('option[value="' + id.replace(/"/g, "") + '"]')) menu.value = id;
      });
    }
    function aggiornaSubDiretto() {
      var acceso = attivaSub.checked;
      bloccoSub.hidden = !acceso;
      if (!acceso) {
        if (!bloccoSubSync) {
          bloccoSubSync = true;
          menu.value = "";
          inputCodice.value = "";
          bloccoSubSync = false;
        }
        var inputSubOff = campoSub.querySelector("input");
        var inputSubAccOff = campoSubAcc ? campoSubAcc.querySelector("input") : null;
        if (inputSubOff) inputSubOff.required = false;
        if (inputSubAccOff) inputSubAccOff.required = false;
        campoSub.hidden = true;
        if (campoSubAcc) campoSubAcc.hidden = true;
        if (notaSub) notaSub.hidden = true;
        return;
      }
      var ricordati = tassiScelti();
      campoSub.hidden = Boolean(ricordati);
      if (campoSubAcc) campoSubAcc.hidden = Boolean(ricordati);
      if (notaSub) notaSub.hidden = Boolean(ricordati);
      var inputSub = campoSub.querySelector("input");
      var inputSubAcc = campoSubAcc ? campoSubAcc.querySelector("input") : null;
      if (inputSub) inputSub.required = !ricordati;
      if (inputSubAcc) inputSubAcc.required = !ricordati;
      if (ricordati && inputSub) inputSub.value = String(ricordati.percentuale);
      if (ricordati && inputSubAcc) inputSubAcc.value = String(ricordati.percentualeAccessorie || ricordati.percentuale);
    }
    attivaSub.addEventListener("change", function () {
      if (bloccoSubSync) return;
      bloccoSubSync = true;
      if (attivaSub.checked) {
        if (!inputCodice.value && codiceLetto && !sedeDiretta(codiceLetto)) inputCodice.value = codiceLetto;
        if (inputCodice.value) selezionaSubDaCodice(inputCodice.value);
      } else {
        menu.value = "";
        inputCodice.value = "";
      }
      bloccoSubSync = false;
      aggiornaSubDiretto();
    });
    menu.addEventListener("change", function () {
      if (bloccoSubSync) return;
      bloccoSubSync = true;
      inputCodice.value = "";
      bloccoSubSync = false;
      aggiornaSubDiretto();
    });
    inputCodice.addEventListener("input", function () {
      if (bloccoSubSync || !attivaSub.checked) return;
      bloccoSubSync = true;
      if (!normalizzaCodiceDiretto(inputCodice.value)) menu.value = "";
      else selezionaSubDaCodice(inputCodice.value);
      bloccoSubSync = false;
      aggiornaSubDiretto();
    });
    if (attivaSub.checked && inputCodice.value) selezionaSubDaCodice(inputCodice.value);
    aggiornaSubDiretto();
    var avvisoMin = document.createElement("p");
    avvisoMin.hidden = true;
    avvisoMin.style.margin = "0";
    avvisoMin.style.color = "#8a2b1d";
    avvisoMin.style.fontSize = "14px";
    avvisoMin.style.fontWeight = "700";
    modulo.appendChild(avvisoMin);
    var azioniMin = document.createElement("div");
    azioniMin.className = "attesa-rui-scelta";
    var registra = document.createElement("button");
    registra.type = "submit";
    registra.className = "attesa-rui-si";
    registra.textContent = "Registra";
    var annulla = document.createElement("button");
    annulla.type = "button";
    annulla.className = "attesa-rui-no";
    annulla.textContent = "Annulla";
    annulla.onclick = function () { chiudiRapida(); if (poi) poi(); };
    azioniMin.appendChild(registra);
    azioniMin.appendChild(annulla);
    var corpoRapido = document.createElement("div");
    corpoRapido.className = "attesa-rui-corpo";
    while (modulo.firstChild) corpoRapido.appendChild(modulo.firstChild);
    modulo.appendChild(corpoRapido);
    modulo.appendChild(azioniMin);
    function manca(messaggio) {
      avvisoMin.hidden = false;
      avvisoMin.textContent = messaggio;
      try { avvisoMin.scrollIntoView({ block: "nearest" }); } catch (e) {}
    }
    modulo.addEventListener("submit", function (evento) {
      evento.preventDefault();
      avvisoMin.hidden = true;
      var prodottoScelto = prodottoRapido();
      if (!prodottoScelto) return manca("Indica la denominazione del prodotto: la provvigione è legata al prodotto.");
      var acceso = attivaSub.checked;
      var collaboratore = acceso && modulo.elements.collaboratore ? modulo.elements.collaboratore.value : "";
      var codiceInviato = acceso ? String(inputCodice.value || "").replace(/[^0-9A-Za-z]/g, "") : "";
      if (acceso && !collaboratore) return manca("Hai spuntato Subagente: sceglilo dall'elenco oppure togli la spunta.");
      if (acceso && (!codiceInviato || sedeDiretta(codiceInviato))) return manca("Hai spuntato Subagente: indica il codice oppure togli la spunta.");
      if (!nostra && !intermediario) return manca("Cerca il codice RUI e attendi il nominativo dell'intermediario.");
      var modalitaScelta = modulo.elements.modalita ? modulo.elements.modalita.value : "";
      if (pagataSenzaForma && !modalitaScelta) return manca("Scegli la modalità di pagamento, oppure Altro.");
      var prodottoCambiato = nostra && (!prodottoIniziale || prodottoScelto.toLowerCase() !== prodottoIniziale.toLowerCase());
      var usaRicordo = !nostra && provvigioneRicordata;
      var chiedeOra = nostra ? (chiedeAliquota || (prodottoCambiato && campoProv && !campoProv.hidden)) : !usaRicordo;
      if (nostra && prodottoCambiato && (!campoProv || campoProv.hidden)) {
        mostraCampiProvvigione();
        return manca("Hai cambiato il prodotto: indica la provvigione legata a questa denominazione.");
      }
      var aliquota = usaRicordo ? provvigioneRicordata.aliquotaRca : (chiedeOra ? modulo.elements.aliquota.value.trim() : aliquote.aliquotaRca);
      var accessorie = usaRicordo
        ? (provvigioneRicordata.aliquotaAccessorie || provvigioneRicordata.aliquotaRca)
        : (chiedeOra && auto ? (modulo.elements.aliquotaAccessorie.value.trim() || aliquota) : (aliquote.aliquotaAccessorie || aliquote.aliquotaRca));
      if (chiedeOra && !String(aliquota || "").trim()) return manca("Indica la provvigione: è obbligatoria e legata al prodotto.");
      if (chiedeOra && auto && campoProvAcc && !String(modulo.elements.aliquotaAccessorie.value || "").trim()) return manca("Indica la provvigione sulle garanzie accessorie.");
      var ricordati = acceso ? tassiScelti() : null;
      var aliquotaCollaboratore = "";
      var aliquotaCollaboratoreAccessorie = "";
      if (acceso && ricordati) {
        aliquotaCollaboratore = String(ricordati.percentuale);
        aliquotaCollaboratoreAccessorie = String(ricordati.percentualeAccessorie || ricordati.percentuale);
      } else if (acceso) {
        aliquotaCollaboratore = modulo.elements.aliquotaCollaboratore.value.trim();
        aliquotaCollaboratoreAccessorie = auto ? (modulo.elements.aliquotaCollaboratoreAccessorie.value.trim() || aliquotaCollaboratore) : aliquotaCollaboratore;
        if (!aliquotaCollaboratore) return manca("Indica la provvigione del subagente.");
        if (auto && !String(modulo.elements.aliquotaCollaboratoreAccessorie.value || "").trim()) return manca("Indica la provvigione del subagente sulle garanzie accessorie.");
      }
      var nominativo = "";
      if (acceso && modulo.elements.collaboratore && modulo.elements.collaboratore.selectedOptions[0]) {
        nominativo = modulo.elements.collaboratore.selectedOptions[0].dataset.nominativo || modulo.elements.collaboratore.selectedOptions[0].textContent;
      }
      chiudiRapida();
      inviaDiretto(file, payload, poi, {
        prodotto: prodottoScelto,
        aliquota: aliquota,
        aliquotaAccessorie: accessorie,
        collaboratore: collaboratore,
        nominativo: nominativo,
        intermediario: intermediario,
        canale: canaleCollab,
        mandatoDiretto: nostra,
        subagente: acceso,
        codiceSubagenzia: codiceInviato,
        aliquotaCollaboratore: aliquotaCollaboratore,
        aliquotaCollaboratoreAccessorie: aliquotaCollaboratoreAccessorie,
        modalita: modalitaScelta,
      });
    });
    cardMin.appendChild(modulo);
  }

  function quadranteRapido(titolo) {
    var box = document.createElement("div");
    box.style.display = "flex";
    box.style.flexDirection = "column";
    box.style.gap = "10px";
    box.style.padding = "14px";
    box.style.borderRadius = "16px";
    box.style.background = "#f7f4ee";
    box.style.border = "1px solid rgba(20,34,46,.12)";
    var heading = document.createElement("p");
    heading.style.margin = "0";
    heading.style.fontFamily = "Georgia, 'Times New Roman', serif";
    heading.style.fontSize = "17px";
    heading.style.fontWeight = "400";
    heading.style.color = "#14222e";
    heading.style.whiteSpace = "nowrap";
    heading.textContent = titolo;
    var corpo = document.createElement("div");
    corpo.style.display = "flex";
    corpo.style.flexDirection = "column";
    corpo.style.gap = "10px";
    box.appendChild(heading);
    box.appendChild(corpo);
    return { box: box, corpo: corpo };
  }

  function campoAliquota(etichetta, nome) {
    var label = document.createElement("label");
    label.textContent = etichetta;
    label.style.display = "flex";
    label.style.flexDirection = "column";
    label.style.gap = "4px";
    label.style.fontSize = "14px";
    var input = document.createElement("input");
    input.name = nome;
    input.inputMode = "decimal";
    input.required = true;
    input.style.border = "1px solid rgba(20, 34, 46, 0.15)";
    input.style.borderRadius = "12px";
    input.style.padding = "8px 10px";
    input.style.background = "#fff";
    input.style.color = "#14222e";
    label.appendChild(input);
    return label;
  }

  function etichettaDataIt(iso) {
    var pezzi = String(iso || "").trim().match(/^(\d{4})-(\d{2})-(\d{2})$/);
    return pezzi ? pezzi[3] + "/" + pezzi[2] + "/" + pezzi[1] : String(iso || "");
  }

  function etichettaModalita(valore) {
    var trovato = "";
    PAGAMENTI.forEach(function (voce) { if (voce[0] === valore) trovato = voce[1]; });
    return trovato || valore || "";
  }

  function etichettaFrazionamento(valore) {
    var trovato = "";
    FRAZIONAMENTI.forEach(function (voce) { if (voce[0] === valore) trovato = voce[1]; });
    return trovato || valore || "";
  }

  function inviaDiretto(file, payload, poi, extra) {
    var draft = payload.draft || {};
    var scheda = payload.diretto || {};
    var prodotto = String(extra.prodotto || scheda.prodotto || draft.prodotto || "").trim();
    var ramo = scheda.salvato ? (scheda.ramo || "") : "";
    var auto = autoRamo(ramo);
    var diretto = typeof extra.mandatoDiretto === "boolean" ? extra.mandatoDiretto : (!extra.intermediario && agenziaNostra(draft));
    var pagata = /^\d{4}-\d{2}-\d{2}$/.test(draft.dataIncasso || "");
    var modalita = extra.modalita || "";
    if (!modalita) PAGAMENTI.forEach(function (voce) { if (voce[0] === draft.modalitaPagamento) modalita = voce[0]; });
    var codiceSub = extra.subagente ? String(extra.codiceSubagenzia || "").replace(/[^0-9A-Za-z]/g, "") : "";
    var sede = sedeDiretta(codiceSub);
    var subNoto = payload.codici && payload.codici.subagenzia && payload.codici.subagenzia.known ? payload.codici.subagenzia : null;
    var collaboratore = extra.subagente ? (extra.collaboratore || "") : "";
    var collaboratoreId = "";
    var collaboratoreReteId = "";
    var nominativo = extra.nominativo || "";
    if (!sede && !collaboratore && subNoto) {
      collaboratoreId = subNoto.collaboratoreId || "";
      collaboratoreReteId = subNoto.collaboratoreReteId || "";
      nominativo = subNoto.denominazione || "";
    } else if (!sede && collaboratore.indexOf("rete:") === 0) {
      collaboratoreReteId = collaboratore.slice(5);
    } else if (!sede) {
      collaboratoreId = collaboratore;
    }
    var body = new FormData();
    body.set("file", file);
    body.set("tipo", "polizza");
    body.set("ruoloDocumento", payload.rinnovo ? "quietanza" : "schema");
    if (window.__brokeraiCondizioniFile) body.set("fileCondizioni", window.__brokeraiCondizioniFile);
    if (window.__brokeraiQuietanzaFile) body.set("fileQuietanza", window.__brokeraiQuietanzaFile);
    (window.__brokeraiSorgenti || []).forEach(function (sorgente) { body.append("sorgente", sorgente); });
    body.set("compagnia", draft.compagnia || "");
    body.set("prodotto", prodotto);
    body.set("ramo", ramo);
    body.set("targa", draft.targa || "");
    body.set("numeroPolizza", draft.numeroPolizza || "");
    body.set("contraente", draft.contraente || "");
    body.set("codiceFiscale", draft.codiceFiscale || "");
    body.set("frazionamento", draft.frazionamento || "");
    body.set("decorrenza", draft.decorrenza || "");
    body.set("prossimaScadenza", draft.prossimaScadenza || "");
    body.set("scadenza", draft.scadenza || "");
    body.set("premioNetto", String(draft.premioNetto || 0));
    body.set("premioNettoRca", String(draft.premioNettoRca || draft.premioNetto || 0));
    body.set("premioNettoAccessorie", String(draft.premioNettoAccessorie || 0));
    body.set("imposte", String(draft.imposte || 0));
    body.set("contributoSsn", String(draft.contributoSsn || 0));
    body.set("premioLordo", String(draft.premioLordo || 0));
    body.set("codiceRamo", scheda.salvato ? (scheda.codiceRamo || "") : "");
    body.set("codiceAgenzia", draft.codiceAgenzia || "");
    body.set("codiceSubagenzia", sede || collaboratoreId || collaboratoreReteId || nominativo ? codiceSub : "");
    body.set("codiceModelloCga", draft.codiceModelloCga || "");
    body.set("decorrenzaOriginaria", scheda.salvato ? (scheda.decorrenzaOriginaria || "") : "");
    body.set("note", draft.note || "");
    var canaleSalvato = diretto ? "mandato_diretto" : (extra.canale === "altro_broker" ? "altro_broker" : "altra_agenzia");
    body.set("canale", canaleSalvato);
    body.set("fornitoreMonte", diretto ? (draft.compagnia || "") : (extra.intermediario || ""));
    body.set("incassoDiretto", "1");
    body.set("incassata", pagata ? "1" : "0");
    body.set("dataIncasso", pagata ? draft.dataIncasso : "");
    body.set("modalita", pagata ? modalita : "");
    body.set("modalitaPrimaRata", "");
    body.set("importoPrimaRata", "");
    body.set("importoQuietanza", draft.importoRata ? String(draft.importoRata) : "");
    body.set("rateizzata", "no");
    if (auto) {
      body.set("aliquotaRca", String(extra.aliquota || ""));
      body.set("aliquotaAccessorie", String(extra.aliquotaAccessorie || extra.aliquota || ""));
    } else {
      body.set("aliquota", String(extra.aliquota || ""));
    }
    body.set("diCollaboratore", !sede && (collaboratoreId || collaboratoreReteId || nominativo) ? "1" : "0");
    if (!sede && extra.aliquotaCollaboratore) {
      body.set("aliquotaCollaboratore", String(extra.aliquotaCollaboratore));
      body.set("aliquotaCollaboratoreAccessorie", String(extra.aliquotaCollaboratoreAccessorie || extra.aliquotaCollaboratore));
    }
    body.set("collaboratoreId", collaboratoreId);
    body.set("collaboratoreReteId", collaboratoreReteId);
    body.set("produttoreEsterno", nominativo);
    body.set("luogoIncasso", !sede && (collaboratoreId || collaboratoreReteId) ? "collaboratore" : "");
    body.set("confermaDuplicato", extra.duplicato ? "1" : "0");
    body.set("letto", "{}");
    body.set("registrato", "{}");
    mostraEsito("Sto registrando la polizza", [], "Può richiedere qualche secondo.");
    fetch("/api/conferma-documento", { method: "POST", body: body, credentials: "same-origin" })
      .then(function (response) { return response.json(); })
      .then(function (result) {
        chiudiEsito();
        if (result && result.ok) {
          function dato(valore) {
            return String(valore == null ? "" : valore).trim();
          }
          function aggiungi(lista, etichetta, valore) {
            var testo = dato(valore);
            if (!testo || testo === "—") return;
            lista.push([etichetta, testo]);
          }
          var voci = [];
          function sezione(nome) { voci.push(["__sez__", nome]); }
          sezione("Polizza");
          aggiungi(voci, "Compagnia", draft.compagnia);
          aggiungi(voci, "Prodotto", prodotto);
          aggiungi(voci, "Ramo", ramo || draft.ramo);
          aggiungi(voci, "Numero polizza", draft.numeroPolizza);
          sezione("Contraente");
          aggiungi(voci, "Contraente", draft.contraente);
          aggiungi(voci, "Codice fiscale / P.IVA", draft.codiceFiscale);
          aggiungi(voci, "Targa", draft.targa);
          sezione("Periodo");
          aggiungi(voci, "Frazionamento", etichettaFrazionamento(draft.frazionamento));
          aggiungi(voci, "Decorrenza", etichettaDataIt(draft.decorrenza));
          aggiungi(voci, "Prossima scadenza", etichettaDataIt(draft.prossimaScadenza));
          aggiungi(voci, "Scadenza annua", etichettaDataIt(draft.scadenza));
          sezione("Premio e pagamento");
          aggiungi(voci, "Premio lordo", draft.premioLordo ? euroTesto(Number(draft.premioLordo)) : "");
          aggiungi(voci, "Tipo di pagamento", etichettaModalita(modalita));
          aggiungi(voci, "Incasso", pagata ? "Incassata" : "Da incassare");
          if (pagata) aggiungi(voci, "Data incasso", etichettaDataIt(draft.dataIncasso));
          if (!sede && (collaboratoreId || collaboratoreReteId)) aggiungi(voci, "Incasso del premio", "Al collaboratore");
          sezione("Rete");
          aggiungi(voci, "Collaborazione", diretto ? "Diretta con la compagnia" : (canaleSalvato === "altro_broker" ? "Altro Broker" : "Con altro intermediario"));
          if (!diretto) aggiungi(voci, "Intermediario", extra.intermediario);
          aggiungi(voci, "Codice agenzia", draft.codiceAgenzia);
          if (extra.subagente) {
            aggiungi(voci, "Subagente", extra.nominativo);
            aggiungi(voci, "Codice subagenzia", codiceSub);
          }
          conservaEsito("Registrazione completata", voci, result.message || "");
          mostraEsito("Registrazione completata", voci, result.message || "", esciDaEsito);
          return;
        }
        if (result && (result.code === "duplicate_open" || result.code === "duplicate_paid")) {
          var doppia = maschera("Quietanza già presente", (result.error || "Vuoi registrarla di nuovo?") );
          doppia.classList.add("attesa-ferma");
          var box = doppia.querySelector(".attesa-rui-card");
          var tasti = document.createElement("div");
          tasti.className = "attesa-rui-scelta";
          var si = document.createElement("button");
          si.type = "button";
          si.className = "attesa-rui-si";
          si.textContent = "Registra comunque";
          var no = document.createElement("button");
          no.type = "button";
          no.className = "attesa-rui-no";
          no.textContent = "Annulla";
          si.onclick = function () {
            doppia.remove();
            extra.duplicato = true;
            inviaDiretto(file, payload, poi, extra);
          };
          no.onclick = function () { doppia.remove(); if (poi) poi(); };
          tasti.appendChild(si);
          tasti.appendChild(no);
          if (box) box.appendChild(tasti);
          return;
        }
        var errore = maschera("Registrazione non riuscita", (result && result.error) || "Riprova.");
        errore.classList.add("attesa-ferma");
        errore.onclick = function () { errore.remove(); if (poi) poi(); };
      })
      .catch(function () {
        chiudiEsito();
        var errore = maschera("Registrazione non riuscita", "Riprova.");
        errore.classList.add("attesa-ferma");
        errore.onclick = function () { errore.remove(); if (poi) poi(); };
      });
  }

  function chiediProcedura(file, payload, poi) {
    var layer = maschera("Come registro questa quietanza?", "");
    layer.classList.add("attesa-ferma");
    var nota = layer.querySelector(".attesa-rui-nota");
    if (nota) nota.hidden = true;
    var card = layer.querySelector(".attesa-rui-card");
    var senzaProdotto = !prodottoDallaQuietanza(payload);
    if (senzaProdotto) {
      var avvisoProdotto = document.createElement("p");
      avvisoProdotto.style.margin = "12px 0 0";
      avvisoProdotto.style.color = "#8a2b1d";
      avvisoProdotto.style.fontSize = "14px";
      avvisoProdotto.style.lineHeight = "1.45";
      avvisoProdotto.textContent = "Sulla quietanza non figura il nome del prodotto: usa la registrazione classica.";
      if (card) card.appendChild(avvisoProdotto);
    }
    var scelta = document.createElement("div");
    scelta.className = "attesa-rui-scelta";
    var diretto = document.createElement("button");
    diretto.type = "button";
    diretto.className = "attesa-rui-si";
    diretto.textContent = "Registrazione rapida";
    diretto.disabled = senzaProdotto;
    if (senzaProdotto) {
      diretto.style.opacity = "0.45";
      diretto.style.cursor = "not-allowed";
      diretto.title = "Non disponibile: manca il prodotto sulla quietanza";
    }
    var manuale = document.createElement("button");
    manuale.type = "button";
    manuale.className = "attesa-rui-no";
    manuale.textContent = "Registrazione classica";
    diretto.onclick = function () {
      if (senzaProdotto) return;
      layer.remove();
      payload.sceltaIncasso = "diretto";
      registraDiretto(file, payload, poi);
    };
    manuale.onclick = function () {
      layer.remove();
      payload.sceltaIncasso = "manuale";
      payload.schedaForzata = true;
      disegna(file, payload, poi, "");
    };
    scelta.appendChild(diretto);
    scelta.appendChild(manuale);
    if (card) card.appendChild(scelta);
  }

  function disegna(file, payload, poi, forza) {
    if (payload && payload.tipo === "polizza" && !payload.schedaForzata && payload.sceltaIncasso !== "manuale" && payload.sceltaIncasso !== "diretto") {
      chiediProcedura(file, payload, poi);
      return;
    }
    if (payload && payload.tipo === "polizza" && payload.sceltaIncasso === "diretto" && !payload.schedaForzata) {
      registraDiretto(file, payload, poi);
      return;
    }
    var precedente = document.getElementById("scheda-documento");
    if (precedente && precedente.chiudi) precedente.chiudi({ sostituisci: true });
    else if (precedente) precedente.remove();
    var sezione = document.createElement("section");
    sezione.id = "scheda-documento";
    sezione.className = "scheda-doc";
    var vista = anteprima(file);
    sezione.appendChild(vista.pannello);
    var colonna = document.createElement("div");
    var tipi = document.createElement("label");
    tipi.className = "scheda-tipo";
    tipi.textContent = "Tipologia riconosciuta";
    var select = document.createElement("select");
    TIPI.forEach(function (tipo) {
      var option = document.createElement("option");
      option.value = tipo[0];
      option.textContent = tipo[1];
      if (tipo[0] === payload.tipo) option.selected = true;
      select.appendChild(option);
    });
    tipi.appendChild(select);
    colonna.appendChild(tipi);

    var stato = {
      avviso: null,
      forzaDuplicato: false,
      bottone: null,
      annulla: function () {
        URL.revokeObjectURL(vista.url);
        chiudiScheda(sezione);
        document.body.classList.remove("revisione-aperta");
        if (poi) poi();
      },
      completato: function (messaggio) {
        var titolo = "La polizza è stata registrata con successo";
        var voci = stato.riepilogo || [];
        var nota = messaggio || "";
        URL.revokeObjectURL(vista.url);
        chiudiScheda(sezione);
        document.body.classList.remove("revisione-aperta");
        if (payload.tipo !== "polizza") {
          if (poi) poi();
          else location.reload();
          return;
        }
        conservaEsito(titolo, voci, nota);
        mostraEsito(titolo, voci, nota, esciDaEsito);
      },
    };

    var form;
    if (payload.tipo === "mandato" && typeof window.__brokeraiApriMandato === "function") {
      URL.revokeObjectURL(vista.url);
      chiudiScheda(sezione);
      window.__brokeraiApriMandato(file, payload.mandato || {}, poi || null);
      return;
    }
    if (payload.tipo === "polizza") {
      form = schedaPolizza(file, payload, stato);
    } else if (payload.tipo === "libretto") {
      var veicolo = payload.libretto || {};
      var persona = veicolo.intestatario || {};
      var semplice = schedaSemplice(file, "libretto", [
        ["Targa", "targa", "", veicolo.targa],
        ["Marca", "marca", "", veicolo.marca],
        ["Modello", "modello", "", veicolo.modello],
        ["Cilindrata", "cilindrata", "", veicolo.cilindrata],
        ["Potenza kW", "potenzaKw", "", veicolo.potenzaKw],
        ["Immatricolazione", "dataImmatricolazione", "date", veicolo.dataImmatricolazione],
        ["Cognome intestatario", "proprietarioCognome", "", persona.cognome],
        ["Nome intestatario", "proprietarioNome", "", persona.nome],
        ["C.F. intestatario", "proprietarioCodiceFiscale", "", persona.codiceFiscale],
        ["Indirizzo", "proprietarioIndirizzo", "", persona.indirizzo],
      ]);
      form = semplice.form;
      stato = semplice.stato;
      stato.annulla = function () {
        URL.revokeObjectURL(vista.url);
        chiudiScheda(sezione);
        document.body.classList.remove("revisione-aperta");
        if (poi) poi();
      };
      stato.completato = function () {
        URL.revokeObjectURL(vista.url);
        chiudiScheda(sezione);
        document.body.classList.remove("revisione-aperta");
        if (poi) poi();
        else location.reload();
      };
      semplice.form.querySelector(".scheda-annulla").addEventListener("click", stato.annulla);
    } else if (payload.tipo === "identita") {
      var identita = payload.identita || {};
      var carta = schedaSemplice(file, "identita", [
        ["Cognome", "identitaCognome", "", identita.cognome],
        ["Nome", "identitaNome", "", identita.nome],
        ["Codice fiscale", "identitaCodiceFiscale", "", identita.codiceFiscale],
        ["Residenza", "identitaIndirizzo", "", identita.residenza],
        ["Data di nascita", "dataNascita", "date", identita.dataNascita],
        ["Comune di nascita", "comuneNascita", "", identita.comuneNascita],
        ["Numero documento", "numeroDocumento", "", identita.numeroDocumento],
        ["Scadenza", "scadenzaDocumento", "date", identita.scadenzaDocumento],
        ["Tipo documento", "tipoDocumento", "", identita.tipoDocumento],
      ]);
      form = carta.form;
      carta.form.querySelector(".scheda-annulla").onclick = function () {
        URL.revokeObjectURL(vista.url);
        chiudiScheda(sezione);
        document.body.classList.remove("revisione-aperta");
        if (poi) poi();
      };
      carta.stato.completato = function (messaggio) {
        var voci = riepilogoModulo(carta.form);
        URL.revokeObjectURL(vista.url);
        chiudiScheda(sezione);
        document.body.classList.remove("revisione-aperta");
        conservaEsito("Documento di riconoscimento archiviato", voci, messaggio || "");
        mostraEsito("Documento di riconoscimento archiviato", voci, messaggio || "", function () {
          if (poi) poi();
          else location.reload();
        });
      };
    } else {
      var altro = payload.altro || {};
      var resto = schedaSemplice(file, "altro", [
        ["Cognome", "altroCognome", "", altro.cognome],
        ["Nome", "altroNome", "", altro.nome],
        ["Codice fiscale", "altroCodiceFiscale", "", altro.codiceFiscale],
        ["Archivio", "archivio", "", altro.archivio || "altro"],
      ]);
      form = resto.form;
      resto.form.querySelector(".scheda-annulla").onclick = function () {
        URL.revokeObjectURL(vista.url);
        chiudiScheda(sezione);
        document.body.classList.remove("revisione-aperta");
        if (poi) poi();
      };
      resto.stato.completato = function () {
        URL.revokeObjectURL(vista.url);
        chiudiScheda(sezione);
        document.body.classList.remove("revisione-aperta");
        if (poi) poi();
        else location.reload();
      };
    }

    colonna.appendChild(form);
    sezione.appendChild(colonna);
    aggiungiNodo.call(document.documentElement, sezione);
    proteggiScheda(sezione);
    sezione.style.position = "fixed";
    sezione.style.inset = "0";
    sezione.style.zIndex = "60";
    sezione.style.overflow = "auto";
    sezione.style.overflowAnchor = "none";
    var vistaFissa = sezione.querySelector(".scheda-vista");
    if (vistaFissa && vistaFissa.tagName !== "IMG") {
      vistaFissa.style.width = "100%";
      vistaFissa.style.height = "calc(100vh - 112px)";
      vistaFissa.style.minHeight = "calc(100vh - 112px)";
    }
    if (form) {
      form.style.maxHeight = "calc(100vh - 88px)";
      form.style.overflow = "auto";
      form.style.overflowAnchor = "none";
    }
    ancoraScorrimento(sezione, sezione);
    if (form) ancoraScorrimento(form, sezione);
    document.body.classList.add("revisione-aperta");
    memorizzaFile(file);
    memorizzaCampi(payload, form);
    segnaVuoti(form);
    form.addEventListener("input", function () {
      segnaVuoti(form);
      memorizzaCampi(payload, form);
    });
    form.addEventListener("change", function () {
      segnaVuoti(form);
      memorizzaCampi(payload, form);
    });
    form.addEventListener("focusout", function () { segnaVuoti(form); });
    form.addEventListener("scroll", function () { memorizzaCampi(payload, form); }, { passive: true });
    select.addEventListener("change", function () {
      if (select.value !== payload.tipo) apri(file, select.value, poi);
    });
  }

  function chiediIncompleto(messaggio, poi) {
    var layer = maschera("Contratto incompleto", messaggio || "Il contratto è incompleto. Inserirlo ugualmente?");
    layer.classList.add("attesa-ferma");
    var card = layer.querySelector(".attesa-rui-card");
    var scelta = document.createElement("div");
    scelta.className = "attesa-rui-scelta";
    var si = document.createElement("button");
    si.type = "button";
    si.className = "attesa-rui-si";
    si.textContent = "Inseriscilo ugualmente";
    var no = document.createElement("button");
    no.type = "button";
    no.className = "attesa-rui-no";
    no.textContent = "Non inserirlo";
    si.onclick = function () { layer.remove(); poi(true); };
    no.onclick = function () { layer.remove(); poi(false); };
    scelta.appendChild(si);
    scelta.appendChild(no);
    if (card) card.appendChild(scelta);
  }
  function chiudiSchedaAperta() {
    var aperta = document.getElementById("scheda-documento");
    if (!aperta) return;
    if (aperta.chiudi) aperta.chiudi({ sostituisci: true });
    else aperta.remove();
  }
  function apri(file, forza, poi, scelta) {
    if (!forza && !scelta) chiudiSchedaAperta();
    var mia = ++richiesta;
    maschera("Sto leggendo il documento", file.name);
    var body = new FormData();
    body.set("file", file);
    if (forza) body.set("forza", forza);
    if (scelta === "accetta") body.set("accettaIncompleto", "1");
    if (scelta === "salta") body.set("saltaIncompleto", "1");
    fetch("/api/parse-policy", { method: "POST", body: body, credentials: "same-origin" })
      .then(function (response) {
        return response.json().then(function (payload) {
          return { ok: response.ok, payload: payload };
        });
      })
      .then(function (esito) {
        if (mia !== richiesta) return;
        chiudiMaschera();
        if (!forza) chiudiSchedaAperta();
        if (!esito.ok) {
          var fine = maschera("Non riesco a leggere il documento", (esito.payload && esito.payload.error) || "Riprova.");
          fine.onclick = function () { fine.remove(); if (poi) poi(); };
          return;
        }
        if (esito.payload && esito.payload.tipo === "incompleto") {
          chiediIncompleto(esito.payload.message, function (si) {
            apri(file, forza, poi, si ? "accetta" : "salta");
          });
          return;
        }
        if (esito.payload && esito.payload.tipo === "libreria") {
          var testo = esito.payload.message || "Archiviato in libreria.";
          var fatto = maschera(esito.payload.titolo || "Libreria prodotti", testo + " Clicca per continuare.");
          fatto.classList.add("attesa-ferma");
          var anello = fatto.querySelector(".attesa-rui-anello");
          if (anello) anello.remove();
          fatto.onclick = function () { fatto.remove(); location.reload(); };
          return;
        }
        // Tabella/schema provvigioni → review React (MandatoReview), non form Cognome/CF.
        if (esito.payload && esito.payload.tipo === "mandato") {
          var mandatoDraft = esito.payload.mandato || {};
          if (typeof window.__brokeraiApriMandato === "function") {
            window.__brokeraiApriMandato(file, mandatoDraft, poi || null);
            return;
          }
          var attesaMandato = 0;
          var timerMandato = setInterval(function () {
            attesaMandato += 1;
            if (typeof window.__brokeraiApriMandato === "function") {
              clearInterval(timerMandato);
              window.__brokeraiApriMandato(file, mandatoDraft, poi || null);
            } else if (attesaMandato >= 40) {
              clearInterval(timerMandato);
              var avviso = maschera(
                "Schema / tabella provvigioni",
                "Ricarica la pagina e riprova, oppure apri Anagrafiche → scheda compagnia e carica il PDF lì.",
              );
              avviso.classList.add("attesa-ferma");
              avviso.onclick = function () {
                avviso.remove();
                if (poi) poi();
              };
            }
          }, 50);
          return;
        }
        disegna(file, esito.payload, poi, forza);
      })
      .catch(function () {
        if (mia !== richiesta || document.getElementById("scheda-documento")) return;
        var fine = maschera("Non riesco a leggere il documento", "Riprova.");
        fine.onclick = function () { fine.remove(); if (poi) poi(); };
      });
  }

  var richiesta = 0;

  window.brokeraiApriScheda = function (file, poi) {
    if (!file) return;
    window.__brokeraiCondizioniFile = null;
    window.__brokeraiQuietanzaFile = null;
    window.__brokeraiSorgenti = [file];
    apri(file, "", poi);
  };
  window.brokeraiMostraScheda = function (file, payload, poi, condizioni, quietanza) {
    if (!file || !payload || document.getElementById("scheda-documento")) return;
    window.__brokeraiCondizioniFile = condizioni || null;
    window.__brokeraiQuietanzaFile = quietanza || null;
    disegna(file, payload, poi || null, "");
  };

  try {
    var esitoSalvato = sessionStorage.getItem("brokerai-esito");
    if (esitoSalvato) {
      var esito = JSON.parse(esitoSalvato);
      mostraEsito(esito.titolo || "La polizza è stata registrata con successo", esito.voci || [], esito.nota || "", esciDaEsito);
    } else if (sessionStorage.getItem("brokerai-fase") === "salvataggio") {
      sessionStorage.removeItem("brokerai-fase");
      sessionStorage.removeItem("brokerai-scheda");
    }
    var salvata = esitoSalvato ? null : sessionStorage.getItem("brokerai-scheda");
    if (salvata) {
      var statoSalvato = JSON.parse(salvata);
      leggiFile().then(function (file) {
        if (!file || !statoSalvato || !statoSalvato.payload || document.getElementById("scheda-documento")) return;
        statoSalvato.payload.sceltaIncasso = statoSalvato.payload.sceltaIncasso || "manuale";
        statoSalvato.payload.schedaForzata = true;
        disegna(file, statoSalvato.payload, null, "");
        var modulo = document.querySelector("#scheda-documento form");
        if (!modulo || !statoSalvato.valori) return;
        Object.keys(statoSalvato.valori).forEach(function (nome) {
          var elemento = modulo.elements[nome];
          if (!elemento) return;
          if (elemento.type === "checkbox") elemento.checked = statoSalvato.valori[nome] === "1";
          else elemento.value = statoSalvato.valori[nome];
        });
        segnaVuoti(modulo);
        memorizzaCampi(statoSalvato.payload, modulo);
        var schedaAperta = document.getElementById("scheda-documento");
        if (schedaAperta) schedaAperta.scorrimentoLibero = true;
        if (statoSalvato.scrollDati) modulo.scrollTop = statoSalvato.scrollDati;
        if (schedaAperta && statoSalvato.scrollScheda) schedaAperta.scrollTop = statoSalvato.scrollScheda;
        setTimeout(function () {
          if (schedaAperta) schedaAperta.scorrimentoLibero = false;
        }, 400);
      });
    }
  } catch (e) {}
})();
