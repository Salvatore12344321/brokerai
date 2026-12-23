(function () {
  if (window.__brokeraiChiedi) return;
  window.__brokeraiChiedi = true;

  var STILE = "chiedi-stili";
  var MEMORIA = "brokerai-chiedi";

  if (!document.getElementById(STILE)) {
    var stile = document.createElement("style");
    stile.id = STILE;
    stile.textContent = [
      ".chiedi-layer{position:fixed;inset:0;z-index:70;overflow:auto;background:rgba(20,34,46,.45);padding:24px}",
      ".chiedi-card{width:min(760px,100%);margin:24px auto 48px;border-radius:28px;background:#fff;padding:24px;color:#14222e}",
      ".chiedi-card h2{margin:0;font-family:Georgia,'Times New Roman',serif;font-size:28px}",
      ".chiedi-card p{font-size:14px;line-height:1.5}",
      ".chiedi-nota{color:#5e584f}",
      ".chiedi-card textarea{width:100%;min-height:120px;margin-top:8px;border:1px solid rgba(20,34,46,.15);border-radius:16px;padding:12px;font:inherit}",
      ".chiedi-azioni{display:flex;gap:10px;margin-top:12px}",
      ".chiedi-invia,.chiedi-chiudi{border:0;border-radius:999px;padding:10px 18px;font-weight:600;cursor:pointer}",
      ".chiedi-invia{background:#c45c26;color:#fff}",
      ".chiedi-invia:disabled{opacity:.6;cursor:default}",
      ".chiedi-chiudi{background:#fff;color:#14222e;box-shadow:inset 0 0 0 1px rgba(20,34,46,.15)}",
      ".chiedi-errore{margin-top:12px;border-radius:16px;background:#fdecec;color:#9f1d1d;padding:12px 14px;font-weight:600}",
      ".chiedi-attesa{margin-top:12px;color:#9a4e22;font-weight:600}",
      ".chiedi-fonti{margin-top:16px;border:2px solid #c45c26;border-radius:16px;background:#f8ece4;padding:12px 14px;font-weight:600}",
      ".chiedi-risposta{margin-top:12px;border-radius:16px;background:#f7f3eb;padding:16px}",
      ".chiedi-importo{margin:0 0 8px;font-family:Georgia,'Times New Roman',serif;font-size:32px}",
      ".chiedi-meta{margin:8px 0 0;color:#5e584f}",
    ].join("");
    document.documentElement.appendChild(stile);
  }

  var rimuoviNodo = Node.prototype.removeChild;
  var sostituisciNodo = Node.prototype.replaceChild;
  function chiediVivo(nodo) {
    if (!nodo) return false;
    if (nodo.id === STILE) return true;
    return nodo.classList && nodo.classList.contains("chiedi-layer") && !nodo.chiusa;
  }
  Node.prototype.removeChild = function (figlio) {
    if (chiediVivo(figlio)) return figlio;
    return rimuoviNodo.call(this, figlio);
  };
  Node.prototype.replaceChild = function (nuovo, vecchio) {
    if (chiediVivo(vecchio)) return vecchio;
    return sostituisciNodo.call(this, nuovo, vecchio);
  };
  if (Element.prototype.remove) {
    var rimuoviDiretto = Element.prototype.remove;
    Element.prototype.remove = function () {
      if (chiediVivo(this)) return;
      return rimuoviDiretto.call(this);
    };
  }
  if (Element.prototype.replaceWith) {
    var rimpiazzaCon = Element.prototype.replaceWith;
    Element.prototype.replaceWith = function () {
      if (chiediVivo(this)) return;
      return rimpiazzaCon.apply(this, arguments);
    };
  }

  document.addEventListener(
    "click",
    function (event) {
      var target = event.target;
      if (!target || !target.closest) return;
      var button = target.closest("[data-chiedi-apri]");
      if (!button) return;
      event.preventDefault();
      event.stopPropagation();
      apri(button.getAttribute("data-chiedi-apri"), button.getAttribute("data-numero") || "", button.getAttribute("data-disponibile") === "1");
    },
    true,
  );

  function apri(id, numero, disponibile) {
    if (!id) return;
    var presente = document.querySelector(".chiedi-layer");
    if (presente && presente.getAttribute("data-polizza") === id) {
      var campo = presente.querySelector("textarea");
      if (campo) campo.focus();
      return;
    }
    if (presente) {
      presente.chiusa = true;
      presente.remove();
    }
    var layer = document.createElement("div");
    layer.className = "chiedi-layer";
    layer.setAttribute("data-polizza", id);
    layer.innerHTML =
      '<div class="chiedi-card" role="dialog" aria-modal="true">' +
      "<h2></h2>" +
      '<p class="chiedi-nota">Il set informativo regola le condizioni: il DIP e il DIP aggiuntivo ne sono la sintesi. Il contratto dice quali di quelle garanzie sono state acquistate, e con quale franchigia o massimale.</p>' +
      '<label>Domanda<textarea maxlength="2000" placeholder="Che massimale ho per i cristalli? Mi si è bruciato il televisore per uno sbalzo di tensione: ho diritto al risarcimento?"></textarea></label>' +
      '<div class="chiedi-azioni"><button type="button" class="chiedi-invia">Chiedi</button><button type="button" class="chiedi-chiudi">Chiudi</button></div>' +
      '<p class="chiedi-attesa" hidden>Sto leggendo il set informativo e il contratto.</p>' +
      '<p class="chiedi-errore" hidden></p>' +
      '<p class="chiedi-fonti" hidden></p>' +
      '<div class="chiedi-risposta" hidden><p class="chiedi-importo" hidden></p><p class="chiedi-testo"></p><p class="chiedi-garanzia chiedi-meta" hidden></p><p class="chiedi-variante chiedi-meta" hidden></p></div>' +
      "</div>";
    document.documentElement.appendChild(layer);
    layer.querySelector("h2").textContent = "Domanda sul contratto " + numero;
    var area = layer.querySelector("textarea");
    var invia = layer.querySelector(".chiedi-invia");
    var errore = layer.querySelector(".chiedi-errore");
    if (!disponibile) {
      area.disabled = true;
      invia.disabled = true;
      errore.hidden = false;
      errore.textContent = "Per chiedere servono entrambi: lo schema di polizza e il Set Informativo collegato dalla Libreria fascicoli.";
    }
    var salvata = leggi(id);
    if (salvata && salvata.domanda) area.value = salvata.domanda;
    if (salvata && salvata.risposta) mostra(layer, salvata);
    layer.querySelector(".chiedi-chiudi").onclick = function () {
      layer.chiusa = true;
      ricorda(id, numero, disponibile, false);
      layer.remove();
    };
    invia.onclick = function () {
      var testo = area.value.replace(/\s+/g, " ").trim();
      if (testo.length < 8) {
        errore.hidden = false;
        errore.textContent = "Scrivi la domanda sul contratto o sul set informativo.";
        return;
      }
      errore.hidden = true;
      layer.querySelector(".chiedi-risposta").hidden = true;
      layer.querySelector(".chiedi-fonti").hidden = true;
      layer.querySelector(".chiedi-attesa").hidden = false;
      invia.disabled = true;
      invia.textContent = "Lettura in corso…";
      salva(id, { domanda: testo });
      ricorda(id, numero, disponibile, true);
      fetch("/api/chiedi", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ polizzaId: id, question: testo }),
      })
        .then(function (response) {
          return response.json();
        })
        .then(function (result) {
          if (!layer.isConnected) layer = riapriSeChiuso(id, numero, disponibile);
          if (!result || !result.ok) {
            var avviso = layer.querySelector(".chiedi-errore");
            avviso.hidden = false;
            avviso.textContent = (result && result.error) || "La domanda non è partita.";
            return;
          }
          var vista = {
            domanda: testo,
            fonti: result.fonti || "",
            importo: result.answer && result.answer.importo ? result.answer.importo : "",
            risposta: result.answer && result.answer.risposta ? result.answer.risposta : "",
            garanzia: result.answer && result.answer.garanzia ? result.answer.garanzia : "",
            variante: result.answer && result.answer.variante ? result.answer.variante : "",
          };
          salva(id, vista);
          ricorda(id, numero, disponibile, true);
          mostra(layer, vista);
        })
        .catch(function () {
          if (!layer.isConnected) layer = riapriSeChiuso(id, numero, disponibile);
          var avviso = layer.querySelector(".chiedi-errore");
          avviso.hidden = false;
          avviso.textContent = "La domanda non è partita.";
        })
        .then(function () {
          if (!layer.isConnected) return;
          layer.querySelector(".chiedi-attesa").hidden = true;
          var bottone = layer.querySelector(".chiedi-invia");
          bottone.disabled = !disponibile;
          bottone.textContent = "Chiedi";
        });
    };
    if (disponibile) area.focus();
  }

  function riapriSeChiuso(id, numero, disponibile) {
    var layer = document.querySelector('.chiedi-layer[data-polizza="' + id + '"]');
    if (layer) return layer;
    apri(id, numero, disponibile);
    return document.querySelector('.chiedi-layer[data-polizza="' + id + '"]');
  }

  function mostra(layer, vista) {
    var fonti = layer.querySelector(".chiedi-fonti");
    fonti.hidden = !vista.fonti;
    fonti.textContent = vista.fonti || "";
    var blocco = layer.querySelector(".chiedi-risposta");
    blocco.hidden = !vista.risposta;
    var importo = layer.querySelector(".chiedi-importo");
    importo.hidden = !vista.importo;
    importo.textContent = vista.importo || "";
    layer.querySelector(".chiedi-testo").textContent = vista.risposta || "";
    var garanzia = layer.querySelector(".chiedi-garanzia");
    garanzia.hidden = !vista.garanzia;
    garanzia.textContent = vista.garanzia ? "Garanzia: " + vista.garanzia : "";
    var variante = layer.querySelector(".chiedi-variante");
    variante.hidden = !vista.variante;
    variante.textContent = vista.variante ? "Condizione: " + vista.variante : "";
  }

  function leggi(id) {
    try {
      var tutto = JSON.parse(sessionStorage.getItem(MEMORIA) || "{}");
      return tutto[id] || null;
    } catch (error) {
      return null;
    }
  }

  function salva(id, vista) {
    try {
      var tutto = JSON.parse(sessionStorage.getItem(MEMORIA) || "{}");
      tutto[id] = Object.assign({}, tutto[id] || {}, vista);
      sessionStorage.setItem(MEMORIA, JSON.stringify(tutto));
    } catch (error) {}
  }

  function ricorda(id, numero, disponibile, aperta) {
    try {
      sessionStorage.setItem(
        "brokerai-chiedi-ultimo",
        JSON.stringify({ id: id, numero: numero, disponibile: disponibile, aperta: aperta, quando: Date.now() }),
      );
    } catch (error) {}
  }

  if (location.pathname === "/polizze") {
    try {
      var ultimo = JSON.parse(sessionStorage.getItem("brokerai-chiedi-ultimo") || "null");
      var gia = ultimo && ultimo.id ? leggi(ultimo.id) : null;
      if (ultimo && ultimo.aperta !== false && ultimo.id && Date.now() - ultimo.quando < 30 * 60 * 1000 && (ultimo.aperta || (gia && gia.risposta))) {
        apri(ultimo.id, ultimo.numero || "", ultimo.disponibile !== false);
      }
    } catch (error) {}
  }
})();
