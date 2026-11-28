// Script "classico" (non modulo), caricato a parte: se l'app non riesce a partire — di solito perché
// su GitHub manca qualche file dopo un aggiornamento — mostra un messaggio chiaro invece di una pagina bianca.
(function () {
  var shown = false;

  function fail() {
    var app = document.getElementById('app');
    if (shown || !app || app.childNodes.length) return;
    shown = true;
    var box = document.createElement('main');
    box.className = 'center';
    var h = document.createElement('h2');
    h.textContent = 'L\'app non riesce ad avviarsi';
    var p = document.createElement('p');
    p.style.maxWidth = '420px';
    p.style.padding = '0 16px';
    p.textContent =
      'Probabilmente su GitHub manca qualche file dopo l\'ultimo aggiornamento. ' +
      'Controlla che nella cartella "js" ci siano tutti e 9 i file dello zip (app, boot, llm, prompts, providers, scenarios, storage, util, voice), ' +
      'poi aspetta un minuto e ricarica la pagina.';
    var b = document.createElement('button');
    b.className = 'pill';
    b.textContent = 'Ricarica';
    b.onclick = function () { location.reload(); };
    box.appendChild(h);
    box.appendChild(p);
    box.appendChild(b);
    app.appendChild(box);
  }

  var mod = document.querySelector('script[type="module"]');
  if (mod) mod.addEventListener('error', fail);
  window.addEventListener('error', function (e) {
    if (e.target && e.target.tagName === 'SCRIPT') fail();
  });
  window.addEventListener('load', function () { setTimeout(fail, 4000); });
})();
