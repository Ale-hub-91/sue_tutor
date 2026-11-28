// Impostazioni in localStorage, sessioni in IndexedDB. Tutto resta sul dispositivo.

import { PROVIDERS, PROVIDER_IDS } from './providers.js';

const SETTINGS_KEY = 'english-coach.settings.v1';

export const defaultSettings = {
  provider: 'groq', // chi parte da zero usa il servizio gratuito
  keys: { anthropic: '', groq: '', gemini: '' }, // una chiave per servizio, solo su questo dispositivo
  models: Object.fromEntries(PROVIDER_IDS.map((id) => [id, PROVIDERS[id].defaultModel])),
  baseUrl: 'https://api.anthropic.com', // solo per Claude: in futuro l'indirizzo del tuo proxy
  level: 'B1',
  rate: 0.95,
  voiceURI: '',
  silenceMs: 3000, // 0 = invio manuale
  autoListen: true,
  showTutorText: true,
};

const isObj = (v) => v && typeof v === 'object' && !Array.isArray(v);

// Quello che arriva da localStorage non è "fidato": ogni campo viene riportato al tipo atteso.
// Qui avviene anche la migrazione dalla versione precedente (una sola "apiKey" e un solo "model", per Claude).
function sanitize(raw) {
  const d = defaultSettings;
  const r = isObj(raw) ? raw : {};
  const s = { ...d, ...r };
  const str = (v, fb) => (typeof v === 'string' ? v : fb);
  const num = (v, fb, min, max) => (Number.isFinite(Number(v)) ? Math.min(max, Math.max(min, Number(v))) : fb);

  const keys = { ...d.keys, ...(isObj(r.keys) ? r.keys : {}) };
  const models = { ...d.models, ...(isObj(r.models) ? r.models : {}) };
  if (typeof r.apiKey === 'string' && r.apiKey && !keys.anthropic) keys.anthropic = r.apiKey;
  if (typeof r.model === 'string' && r.model && !isObj(r.models)) models.anthropic = r.model;
  if (!r.provider && typeof r.apiKey === 'string' && r.apiKey) s.provider = 'anthropic';
  PROVIDER_IDS.forEach((id) => {
    keys[id] = str(keys[id], '');
    models[id] = str(models[id], d.models[id]) || d.models[id];
  });
  s.keys = Object.fromEntries(PROVIDER_IDS.map((id) => [id, keys[id]]));
  s.models = Object.fromEntries(PROVIDER_IDS.map((id) => [id, models[id]]));
  delete s.apiKey;
  delete s.model;

  s.provider = PROVIDER_IDS.includes(s.provider) ? s.provider : d.provider;
  s.baseUrl = str(s.baseUrl, d.baseUrl);
  s.voiceURI = str(s.voiceURI, d.voiceURI);
  s.level = ['A2', 'B1', 'B2', 'C1'].includes(s.level) ? s.level : d.level;
  s.rate = num(s.rate, d.rate, 0.5, 1.5);
  s.silenceMs = num(s.silenceMs, d.silenceMs, 0, 10000);
  s.autoListen = !!s.autoListen;
  s.showTutorText = !!s.showTutorText;
  return s;
}

export function loadSettings() {
  try {
    const raw = localStorage.getItem(SETTINGS_KEY);
    return sanitize(raw ? JSON.parse(raw) : {});
  } catch {
    return sanitize({});
  }
}

export function saveSettings(s) {
  try {
    localStorage.setItem(SETTINGS_KEY, JSON.stringify(s));
  } catch {
    /* storage pieno o bloccato: ignoriamo */
  }
}

// ---- Sessioni (IndexedDB) ----
const DB_NAME = 'english-coach';
const STORE = 'sessions';

function openDb() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE, { keyPath: 'id' });
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function tx(mode, fn) {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const t = db.transaction(STORE, mode);
    const req = fn(t.objectStore(STORE));
    t.oncomplete = () => resolve(req ? req.result : undefined);
    t.onerror = () => reject(t.error);
    t.onabort = () => reject(t.error);
  });
}

export const saveSession = (s) => tx('readwrite', (st) => st.put(s));
export const getSession = (id) => tx('readonly', (st) => st.get(id));
export const deleteSession = (id) => tx('readwrite', (st) => st.delete(id));
export const clearSessions = () => tx('readwrite', (st) => st.clear());
export async function listSessions() {
  const all = (await tx('readonly', (st) => st.getAll())) || [];
  return all.sort((a, b) => b.startedAt - a.startedAt);
}

// Chiede al browser di non cancellare i dati quando lo spazio scarseggia.
export async function requestPersistence() {
  try {
    await navigator.storage?.persist?.();
  } catch {
    /* non critico */
  }
}
