# English Coach

App per esercitarsi a **parlare inglese** con un tutor AI: colloqui, lavoro, viaggi e conversazione libera.
È una PWA: si pubblica gratis su GitHub Pages e si installa sul telefono dal browser, come un'app.

- Conversazione vocale a turni (microfono → tutor risponde a voce)
- 13 scenari (colloquio HR, colloquio tecnico, negoziazione stipendio, stand-up, call col cliente, aeroporto, hotel, ristorante…) + scenario tuo + chiacchierata libera
- Livelli A2 / B1 / B2 / C1
- Tasto 💡 se sei bloccato, 🇮🇹 per tradurre le risposte, modalità "ascolto" con testo nascosto
- Feedback a fine sessione: correzioni, vocabolario utile, punteggi, prossimi passi
- Storico sulle sessioni, serie di giorni consecutivi
- Voce gratuita del browser (nessun costo oltre alle chiamate al servizio AI)
- **Servizio AI a scelta**: Claude (a pagamento), Groq o Google Gemini (piani gratuiti). Si cambia dalle Impostazioni, ogni servizio ricorda la sua chiave

## 1. Pubblicare su GitHub (una volta sola)

1. Su github.com crea un nuovo repository (es. `english-coach`), pubblico.
2. Carica **tutti i file di questa cartella** nella radice del repository, mantenendo le sottocartelle `css/`, `js/`, `icons/`
   (da computer: *Add file → Upload files* e trascina dentro cartelle e file; oppure usa `git push`).
3. Vai in **Settings → Pages**. In *Build and deployment* scegli **Deploy from a branch**, branch `main`, cartella `/ (root)`, poi *Save*.
4. Dopo circa un minuto l'app è online su `https://TUO-UTENTE.github.io/english-coach/`.

## 2. Installare sul telefono Android

1. Apri l'indirizzo qui sopra con **Chrome** sul telefono.
2. Menu ⋮ → **Installa app** (o *Aggiungi a schermata Home*).
3. Apri l'icona **English Coach**, vai in ⚙️ **Impostazioni**, scegli il **servizio AI**, incolla la sua **chiave API** (vedi sezione 3) e premi *Prova la connessione*.
4. Concedi il permesso al microfono quando Chrome lo chiede. Scegli uno scenario e parla.

Ogni volta che aggiorni i file su GitHub, l'app si aggiorna da sola alla successiva apertura con internet.

## 3. Chiave API e costi

| Servizio | Costo | Dove creare la chiave | Modello predefinito |
|---|---|---|---|
| Groq | gratis, con limiti giornalieri | console.groq.com/keys | `llama-3.3-70b-versatile` |
| Google Gemini | gratis, con limiti | aistudio.google.com/apikey | `gemini-3.5-flash-lite` |
| Claude (Anthropic) | a consumo (pochi centesimi a sessione) | console.anthropic.com/settings/keys | `claude-haiku-5-5` |

- Nei piani gratuiti, se compare "limite raggiunto", aspetta o cambia modello/servizio. I limiti e i modelli gratuiti cambiano nel tempo: se un modello non è più disponibile scrivi il nome di un altro nel campo *Modello*.
- Con Claude imposta un **limite di spesa mensile** sulla console.
- Con Gemini gratuito Google può usare i testi inviati per migliorare i suoi prodotti: non dire dati personali o riservati.
- Le chiavi sono salvate **solo sul tuo telefono** (localStorage). Va bene per uso personale; **non pubblicare l'app con una chiave dentro il codice**.

### Sicurezza (repository pubblico)

- Nel codice **non c'è nessuna chiave o password**: la chiave la inserisci tu dal telefono e non finisce mai su GitHub.
- Non scrivere mai la chiave in un file del repository, nemmeno "per provare".
- Le pagine GitHub Pages dello stesso account condividono lo stesso dominio (`TUO-UTENTE.github.io`) e quindi lo stesso `localStorage`: non pubblicare sullo stesso account altre pagine di cui non ti fidi, perché potrebbero leggere la chiave. Per isolarla del tutto serve un dominio personalizzato.
- Se sospetti una fuga, revoca la chiave dalla console del servizio e creane un'altra. Con Claude imposta anche un limite di spesa.
- Una Content Security Policy in `index.html` consente solo il codice del sito e le chiamate a `api.anthropic.com`, `api.groq.com` e `generativelanguage.googleapis.com`. Se userai un tuo proxy, aggiungi il suo indirizzo in `connect-src`.
- Ogni chiave viene inviata solo al proprio servizio, sempre via HTTPS. Quella di Gemini viaggia in un'intestazione, mai nell'indirizzo (così non finisce nei log).
- L'app rifiuta indirizzi API non HTTPS e chiavi con caratteri non validi.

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
js/llm.js             chiamate ai servizi AI (Claude, Groq, Gemini) con streaming
js/providers.js       elenco dei servizi, modelli e link per le chiavi
js/voice.js           microfono e voce (Web Speech API)
js/prompts.js         istruzioni del tutor, del feedback, dei suggerimenti
js/scenarios.js       scenari: aggiungine uno copiando un blocco
js/storage.js         impostazioni e storico sul dispositivo
```

## Aggiornare l'app su GitHub

Caricare solo i file "che già c'erano" non basta: le versioni nuove possono aggiungere file (per esempio `js/providers.js`, `js/boot.js`). La strada più sicura:
1. Estrai lo zip sul computer.
2. Nel repository apri la cartella `js`, poi *Add file → Upload files* e trascina **tutti** i file della cartella `js` dello zip; fai lo stesso nella radice e in `css` e `icons`. Conferma con *Commit changes*.
3. Controlla che in `js` ci siano 9 file: `app, boot, llm, prompts, providers, scenarios, storage, util, voice`.
4. Aspetta circa un minuto (tab *Actions* con il segno verde) e ricarica la pagina.

Se dopo un aggiornamento vedi "L'app non riesce ad avviarsi", manca almeno uno di quei file.

## 6. Limiti noti

- Il riconoscimento vocale di Chrome su Android invia l'audio al servizio di Google e richiede internet.
- Chrome riavvia il microfono a ogni pausa e può emettere un breve "bip": è un comportamento del browser.
- Le voci disponibili dipendono dal telefono (Impostazioni → Voce del tutor; puoi installare voci migliori da *Impostazioni Android → Sintesi vocale*).

## 7. Se un giorno vuoi pubblicarla e venderla

Il codice è già predisposto: l'indirizzo dell'API di Claude è un'impostazione (`baseUrl`) e i servizi sono moduli separati. I passi tipici sarebbero:
1. un piccolo server intermedio (Cloudflare Workers / Vercel) che custodisce la chiave e applica limiti per utente;
2. login e abbonamento (es. Stripe);
3. voci e riconoscimento a pagamento (qualità uguale su ogni telefono, anche iPhone);
4. nome e logo definitivi ("English Coach" è un nome provvisorio) e informativa privacy.
