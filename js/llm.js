// Client per l'API Messages di Anthropic, chiamata direttamente dal browser.
// Per un'eventuale versione pubblica basta cambiare "baseUrl" in un proprio proxy
// che custodisce la chiave: il resto del codice non cambia.

// La chiave viaggia solo su HTTPS (http è ammesso unicamente per prove in locale).
function endpoint(settings) {
  const base = String(settings.baseUrl || 'https://api.anthropic.com').trim().replace(/\/+$/, '');
  let u;
  try {
    u = new URL(base);
  } catch {
    throw new Error('Indirizzo API non valido: controllalo nelle Impostazioni (Avanzate).');
  }
  const local = u.hostname === 'localhost' || u.hostname === '127.0.0.1';
  if (u.protocol !== 'https:' && !(local && u.protocol === 'http:')) {
    throw new Error('L\'indirizzo API deve iniziare con https:// per proteggere la tua chiave.');
  }
  return `${base}/v1/messages`;
}

function headers(settings) {
  return {
    'content-type': 'application/json',
    'x-api-key': settings.apiKey,
    'anthropic-version': '2023-06-01',
    // Obbligatorio per chiamare l'API da un browser con la propria chiave.
    'anthropic-dangerous-direct-browser-access': 'true',
  };
}

async function toError(res) {
  let msg = `Errore ${res.status}`;
  try {
    const j = await res.json();
    if (j?.error?.message) msg = j.error.message;
  } catch {
    /* corpo non JSON */
  }
  const err = new Error(msg);
  err.status = res.status;
  return err;
}

// Risposta completa (non in streaming): per feedback, suggerimenti, traduzioni.
export async function chat({ settings, system, messages, maxTokens = 600, signal }) {
  const res = await fetch(endpoint(settings), {
    method: 'POST',
    headers: headers(settings),
    body: JSON.stringify({ model: settings.model, max_tokens: maxTokens, system, messages }),
    signal,
  });
  if (!res.ok) throw await toError(res);
  const data = await res.json();
  return (data.content || []).filter((b) => b.type === 'text').map((b) => b.text).join('');
}

// Risposta in streaming: onDelta riceve ogni pezzetto di testo appena arriva,
// così la voce può iniziare a parlare dopo la prima frase invece che a risposta finita.
export async function chatStream({ settings, system, messages, maxTokens = 300, signal }, onDelta) {
  const res = await fetch(endpoint(settings), {
    method: 'POST',
    headers: headers(settings),
    body: JSON.stringify({ model: settings.model, max_tokens: maxTokens, system, messages, stream: true }),
    signal,
  });
  if (!res.ok) throw await toError(res);

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buf = '';
  let full = '';
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    buf += decoder.decode(value, { stream: true }).replace(/\r\n/g, '\n');
    let idx;
    while ((idx = buf.indexOf('\n\n')) >= 0) {
      const event = buf.slice(0, idx);
      buf = buf.slice(idx + 2);
      const line = event.split('\n').find((l) => l.startsWith('data:'));
      if (!line) continue;
      let j;
      try {
        j = JSON.parse(line.slice(5).trim());
      } catch {
        continue;
      }
      if (j.type === 'content_block_delta' && j.delta?.type === 'text_delta') {
        full += j.delta.text;
        onDelta(j.delta.text, full);
      } else if (j.type === 'error') {
        throw new Error(j.error?.message || 'Errore durante lo streaming');
      }
    }
  }
  return full;
}

export function friendlyError(e) {
  if (!e) return 'Errore sconosciuto';
  if (e.status === 401 || e.status === 403) return 'Chiave API non valida o senza permessi. Controllala nelle Impostazioni.';
  if (e.status === 404) return 'Modello non trovato. Controlla il nome del modello nelle Impostazioni.';
  if (e.status === 429) return 'Troppe richieste: riprova tra qualche secondo.';
  if (e.status === 529 || e.status >= 500) return 'Il servizio è momentaneamente sovraccarico: riprova.';
  if (e instanceof TypeError) return 'Nessuna connessione a internet (o endpoint non raggiungibile).';
  return e.message || 'Errore sconosciuto';
}
