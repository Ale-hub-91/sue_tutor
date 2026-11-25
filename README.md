# English Coach

App per esercitarsi a **parlare inglese** con un tutor AI: colloqui, lavoro, viaggi e conversazione libera.
È una PWA: si pubblica gratis su GitHub Pages e si installa sul telefono dal browser, come un'app.

- Conversazione vocale a turni (microfono → tutor risponde a voce)
- 13 scenari (colloquio HR, colloquio tecnico, negoziazione stipendio, stand-up, call col cliente, aeroporto, hotel, ristorante…) + scenario tuo + chiacchierata libera
- Livelli A2 / B1 / B2 / C1
- Tasto 💡 se sei bloccato, 🇮🇹 per tradurre le risposte, modalità "ascolto" con testo nascosto
- Feedback a fine sessione: correzioni, vocabolario utile, punteggi, prossimi passi
- Storico sulle sessioni, serie di giorni consecutivi
- Voce gratuita del browser (nessun costo oltre alle chiamate all'API)

## 1. Pubblicare su GitHub (una volta sola)

1. Su github.com crea un nuovo repository (es. `english-coach`), pubblico.
2. Carica **tutti i file di questa cartella** nella radice del repository, mantenendo le sottocartelle `css/`, `js/`, `icons/`
   (da computer: *Add file → Upload files* e trascina dentro cartelle e file; oppure usa `git push`).
3. Vai in **Settings → Pages**. In *Build and deployment* scegli **Deploy from a branch**, branch `main`, cartella `/ (root)`, poi *Save*.
4. Dopo circa un minuto l'app è online su `https://TUO-UTENTE.github.io/english-coach/`.

## 2. Installare sul telefono Android

1. Apri l'indirizzo qui sopra con **Chrome** sul telefono.
2. Menu ⋮ → **Installa app** (o *Aggiungi a schermata Home*).
3. Apri l'icona **English Coach**, vai in ⚙️ **Impostazioni**, incolla la tua **chiave API Anthropic** e premi *Prova la connessione*.
4. Concedi il permesso al microfono quando Chrome lo chiede. Scegli uno scenario e parla.

Ogni volta che aggiorni i file su GitHub, l'app si aggiorna da sola alla successiva apertura con internet.

## 3. Chiave API e costi

- La chiave si crea su console.anthropic.com. Imposta un **limite di spesa mensile** lì.
- Il modello predefinito è `claude-haiku-5-5` (veloce ed economico). Puoi cambiarlo nelle Impostazioni.
- La chiave è salvata **solo sul tuo telefono** (localStorage). Va bene per uso personale; **non pubblicare l'app con la chiave dentro il codice**.

### Sicurezza (repository pubblico)

- Nel codice **non c'è nessuna chiave o password**: la chiave la inserisci tu dal telefono e non finisce mai su GitHub.
- Non scrivere mai la chiave in un file del repository, nemmeno "per provare".
- Le pagine GitHub Pages dello stesso account condividono lo stesso dominio (`TUO-UTENTE.github.io`) e quindi lo stesso `localStorage`: non pubblicare sullo stesso account altre pagine di cui non ti fidi, perché potrebbero leggere la chiave. Per isolarla del tutto serve un dominio personalizzato.
- La chiave API ha comunque un limite di spesa: impostalo su console.anthropic.com e, se sospetti una fuga, revocala da lì.
- Una Content Security Policy in `index.html` consente solo il codice del sito e le chiamate a `api.anthropic.com`. Se userai un tuo proxy, aggiungi il suo indirizzo in `connect-src`.
- L'app rifiuta indirizzi API non HTTPS, così la chiave non viaggia mai in chiaro.

## 4. Provare in locale (opzionale)

```bash
python3 -m http.server 8000
# poi apri http://localhost:8000 in Chrome
```
Microfono e service worker funzionano solo su `https://` o su `localhost`, quindi non aprire `index.html` con doppio clic.

## 5. Struttura

```
index.html            pagina unica
manifest.webmanifest  dati per l'installazione
sw.js                 service worker (offline + aggiornamenti)
css/style.css         stile (tema chiaro/scuro automatico)
js/app.js             schermate e logica della conversazione
js/llm.js             chiamate all'API Anthropic (streaming)
js/voice.js           microfono e voce (Web Speech API)
js/prompts.js         istruzioni del tutor, del feedback, dei suggerimenti
js/scenarios.js       scenari: aggiungine uno copiando un blocco
js/storage.js         impostazioni e storico sul dispositivo
```

## 6. Limiti noti

- Il riconoscimento vocale di Chrome su Android invia l'audio al servizio di Google e richiede internet.
- Chrome riavvia il microfono a ogni pausa e può emettere un breve "bip": è un comportamento del browser.
- Le voci disponibili dipendono dal telefono (Impostazioni → Voce del tutor; puoi installare voci migliori da *Impostazioni Android → Sintesi vocale*).

## 7. Se un giorno vuoi pubblicarla e venderla

Il codice è già predisposto: l'indirizzo dell'API è un'impostazione (`baseUrl`). I passi tipici sarebbero:
1. un piccolo server intermedio (Cloudflare Workers / Vercel) che custodisce la chiave e applica limiti per utente;
2. login e abbonamento (es. Stripe);
3. voci e riconoscimento a pagamento (qualità uguale su ogni telefono, anche iPhone);
4. nome e logo definitivi ("English Coach" è un nome provvisorio) e informativa privacy.
