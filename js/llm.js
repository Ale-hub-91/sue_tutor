// Client per i servizi LLM, chiamati direttamente dal browser: Claude (Anthropic), Groq, Google Gemini.
// Ogni servizio ha un "adattatore" che sa costruire la richiesta e leggere la risposta; il resto
// dell'app usa sempre e solo chat() e chatStream(), senza sapere quale servizio c'è dietro.
// Le chiavi viaggiano solo su HTTPS verso domini fissi (la CSP di index.html impedisce altre destinazioni).

import { activeKey, activeModel } from './providers.js';

// Errore generato qui (chiave mancante o malformata): il messaggio è già chiaro, non va riscritto.
function authError(msg) {
  const e = new Error(msg);
  e.status = 401;
  e.local = true;
  return e;
}

// Claude: l'indirizzo è configurabile (per un futuro proxy) ma deve essere HTTPS (http solo in locale).
function anthropicBase(settings) {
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
  return base;
}

const ADAPTERS = {
  anthropic: {
    build({ settings, key, model, system, messages, maxTokens, stream }) {
      return {
        url: `${anthropicBase(settings)}/v1/messages`,
        headers: {
          'content-type': 'application/json',
          'x-api-key': key,
          'anthropic-version': '2023-06-01',
          // Obbligatorio per chiamare l'API da un browser con la propria chiave.
          'anthropic-dangerous-direct-browser-access': 'true',
        },
        body: { model, max_tokens: maxTokens, system, messages, ...(stream ? { stream: true } : {}) },
      };
    },
    full: (d) => (d.content || []).filter((b) => b.type === 'text').map((b) => b.text).join(''),
    delta: (j) => (j.type === 'content_block_delta' && j.delta?.type === 'text_delta' ? j.delta.text : ''),
    error: (j) => (j.type === 'error' ? j.error?.message || 'Errore durante lo streaming' : null),
  },

  // Groq: API compatibile con OpenAI.
  groq: {
    build({ key, model, system, messages, maxTokens, stream }) {
      const reasoning = /gpt-oss/i.test(model);
      return {
        url: 'https://api.groq.com/openai/v1/chat/completions',
        headers: { 'content-type': 'application/json', authorization: `Bearer ${key}` },
        body: {
          model,
          messages: [{ role: 'system', content: system }, ...messages],
          // i modelli "ragionanti" consumano parte del limite per pensare: lasciamo margine e poco ragionamento
          max_tokens: maxTokens + (reasoning ? 500 : 0),
          ...(reasoning ? { reasoning_effort: 'low' } : {}),
          ...(stream ? { stream: true } : {}),
        },
      };
    },
    full: (d) => d.choices?.[0]?.message?.content || '',
    delta: (j) => j.choices?.[0]?.delta?.content || '',
    error: (j) => (j.error ? j.error.message || 'Errore durante lo streaming' : null),
  },

  // Gemini: formato "generateContent". La chiave va nell'intestazione, mai nell'indirizzo.
  gemini: {
    build({ key, model, system, messages, maxTokens, stream }) {
      if (!/^[\w.-]+$/.test(model)) throw new Error('Nome del modello non valido.');
      const method = stream ? 'streamGenerateContent?alt=sse' : 'generateContent';
      return {
        url: `https://generativelanguage.googleapis.com/v1beta/models/${model}:${method}`,
        headers: { 'content-type': 'application/json', 'x-goog-api-key': key },
        body: {
          systemInstruction: { parts: [{ text: system }] },
          contents: messages.map((m) => ({ role: m.role === 'assistant' ? 'model' : 'user', parts: [{ text: m.content }] })),
          // i modelli Gemini 3 possono "pensare" prima di rispondere e quei token contano nel limite: margine extra
          generationConfig: { maxOutputTokens: maxTokens + 600 },
        },
      };
    },
    full(d) {
      if (d.promptFeedback?.blockReason) throw new Error('Richiesta bloccata dai filtri di Google. Riprova con altre parole.');
      return textOf(d);
    },
    delta: (j) => textOf(j),
    error: (j) => (j.error ? j.error.message || 'Errore durante lo streaming' : null),
  },
};

function textOf(d) {
  const parts = d.candidates?.[0]?.content?.parts || [];
  return parts.filter((p) => !p.thought && typeof p.text === 'string').map((p) => p.text).join('');
}

function prepare(opts) {
  const { settings } = opts;
  const adapter = ADAPTERS[settings.provider];
  if (!adapter) throw new Error('Servizio non riconosciuto: sceglilo nelle Impostazioni.');
  const key = activeKey(settings);
  if (!key) throw authError('Manca la chiave API: inseriscila nelle Impostazioni.');
  // una chiave finisce in un'intestazione HTTP: solo caratteri ASCII visibili
  if (!/^[\x21-\x7E]+$/.test(key)) throw authError('La chiave contiene caratteri non validi: ricopiala con attenzione.');
  const model = activeModel(settings);
  if (!model) throw new Error('Manca il nome del modello: sceglilo nelle Impostazioni.');
  const req = adapter.build({ ...opts, key, model });
  return { adapter, req };
}

async function toError(res) {
  let msg = `Errore ${res.status}`;
  try {
    const j = await res.json();
    const m = j?.error?.message || j?.message;
    if (typeof m === 'string' && m) msg = m;
  } catch {
    /* corpo non JSON */
  }
  const err = new Error(msg);
  err.status = res.status;
  return err;
}

// Risposta completa (non in streaming): per feedback, suggerimenti, traduzioni.
export async function chat({ settings, system, messages, maxTokens = 600, signal }) {
  const { adapter, req } = prepare({ settings, system, messages, maxTokens, stream: false });
  const res = await fetch(req.url, { method: 'POST', headers: req.headers, body: JSON.stringify(req.body), signal });
  if (!res.ok) throw await toError(res);
  return adapter.full(await res.json());
}

// Risposta in streaming: onDelta riceve ogni pezzetto di testo appena arriva,
// così la voce può iniziare a parlare dopo la prima frase invece che a risposta finita.
export async function chatStream({ settings, system, messages, maxTokens = 300, signal }, onDelta) {
  const { adapter, req } = prepare({ settings, system, messages, maxTokens, stream: true });
  const res = await fetch(req.url, { method: 'POST', headers: req.headers, body: JSON.stringify(req.body), signal });
  if (!res.ok) throw await toError(res);

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buf = '';
  let full = '';

  const handle = (event) => {
    const line = event.split('\n').filter((l) => l.startsWith('data:')).map((l) => l.slice(5).trim()).join('');
    if (!line || line === '[DONE]') return;
    let j;
    try {
      j = JSON.parse(line);
    } catch {
      return;
    }
    const err = adapter.error(j);
    if (err) throw new Error(err);
    const t = adapter.delta(j);
    if (t) {
      full += t;
      onDelta(t, full);
    }
  };

  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    buf += decoder.decode(value, { stream: true }).replace(/\r\n/g, '\n');
    let idx;
    while ((idx = buf.indexOf('\n\n')) >= 0) {
      const event = buf.slice(0, idx);
      buf = buf.slice(idx + 2);
      handle(event);
    }
  }
  if (buf.trim()) handle(buf); // ultimo evento senza riga vuota finale
  return full;
}

export function friendlyError(e) {
  if (!e) return 'Errore sconosciuto';
  if (e.local) return e.message;
  if (e.status === 401 || e.status === 403) return 'Chiave API non valida o senza permessi. Controllala nelle Impostazioni.';
  if (e.status === 400 && /api key|api_key/i.test(e.message || '')) return 'Chiave API non valida. Controllala nelle Impostazioni.';
  if (e.status === 404) return 'Modello non trovato o non disponibile per il tuo account. Scegline un altro nelle Impostazioni.';
  if (e.status === 429) return 'Limite di richieste raggiunto (nei piani gratuiti è normale): aspetta un po\' o riprova più tardi.';
  if (e.status === 529 || e.status >= 500) return 'Il servizio è momentaneamente sovraccarico: riprova.';
  if (e instanceof TypeError) return 'Nessuna connessione a internet, o servizio non raggiungibile.';
  return e.message || 'Errore sconosciuto';
}
