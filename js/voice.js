// Voce gratuita del browser: Web Speech API (riconoscimento) + speechSynthesis (lettura).
// Tutto è dietro a un'interfaccia piccola, così in futuro si potrà sostituire con
// servizi a pagamento (Whisper, TTS neurali) senza toccare il resto dell'app.

const SR = typeof window !== 'undefined' ? window.SpeechRecognition || window.webkitSpeechRecognition : null;
export const sttSupported = !!SR;
export const ttsSupported = typeof window !== 'undefined' && 'speechSynthesis' in window;

// ---------- Riconoscimento vocale ----------
// Chrome su Android chiude il riconoscimento a ogni pausa: lo riavviamo noi e accumuliamo il testo,
// finché non tocchi il microfono (invio manuale) o scade il silenzio impostato (invio automatico).
export function createListener({ lang = 'en-US', silenceMs = 0, onText, onDone, onError }) {
  const rec = new SR();
  rec.lang = lang;
  rec.interimResults = true;
  rec.continuous = false; // più affidabile su Android della modalità continua
  rec.maxAlternatives = 1;

  let active = false;
  let cancelled = false;
  let finished = false;
  let finalText = '';
  let interim = '';
  let timer = null;
  let noSpeech = 0;

  const getText = () => `${finalText} ${interim}`.trim();

  function armTimer() {
    clearTimeout(timer);
    if (!silenceMs) return;
    timer = setTimeout(() => {
      if (getText()) stop();
    }, silenceMs);
  }

  function finish() {
    if (finished) return;
    finished = true;
    clearTimeout(timer);
    if (!cancelled) onDone?.(getText());
  }

  rec.onresult = (e) => {
    noSpeech = 0;
    interim = '';
    for (let i = e.resultIndex; i < e.results.length; i++) {
      const r = e.results[i];
      if (r.isFinal) finalText += (finalText ? ' ' : '') + r[0].transcript.trim();
      else interim += r[0].transcript;
    }
    onText?.(getText());
    armTimer();
  };

  rec.onerror = (e) => {
    if (e.error === 'aborted') return;
    if (e.error === 'no-speech') {
      noSpeech++;
      if (noSpeech >= 2 && !getText()) stop(); // silenzio prolungato: smetti di ascoltare
      return;
    }
    active = false;
    onError?.(e.error);
  };

  rec.onend = () => {
    if (interim) {
      finalText += (finalText ? ' ' : '') + interim.trim();
      interim = '';
    }
    if (active) {
      try {
        rec.start();
      } catch {
        active = false;
        finish();
      }
    } else {
      finish();
    }
  };

  function start() {
    active = true;
    try {
      rec.start();
    } catch {
      /* già avviato */
    }
  }
  function stop() {
    active = false;
    clearTimeout(timer);
    try {
      rec.stop();
    } catch {
      finish();
    }
  }
  function abort() {
    active = false;
    cancelled = true;
    clearTimeout(timer);
    try {
      rec.abort();
    } catch {
      /* niente */
    }
  }
  return { start, stop, abort };
}

// ---------- Sintesi vocale ----------
export function getEnglishVoices() {
  if (!ttsSupported) return [];
  return speechSynthesis.getVoices().filter((v) => /^en[-_]/i.test(v.lang));
}

export function whenVoicesReady(cb) {
  if (!ttsSupported) return;
  const f = () => cb(getEnglishVoices());
  f();
  speechSynthesis.addEventListener?.('voiceschanged', f);
}

class Speaker {
  constructor() {
    this.pending = 0;
    this.gen = 0;
    this.waiters = [];
  }
  speak(text, { rate = 1, voiceURI = '' } = {}) {
    if (!ttsSupported || !text) return;
    const u = new SpeechSynthesisUtterance(text);
    u.lang = 'en-US';
    u.rate = rate;
    const v = voiceURI ? speechSynthesis.getVoices().find((x) => x.voiceURI === voiceURI) : null;
    if (v) {
      u.voice = v;
      u.lang = v.lang;
    }
    const gen = this.gen;
    this.pending++;
    const done = () => {
      if (gen !== this.gen) return; // evento di un'utterance già cancellata
      this.pending = Math.max(0, this.pending - 1);
      if (this.pending === 0) this._flush();
    };
    u.onend = done;
    u.onerror = done;
    speechSynthesis.speak(u);
  }
  cancel() {
    this.gen++;
    this.pending = 0;
    if (ttsSupported) speechSynthesis.cancel();
    this._flush();
  }
  idle() {
    return this.pending === 0 ? Promise.resolve() : new Promise((r) => this.waiters.push(r));
  }
  _flush() {
    const w = this.waiters;
    this.waiters = [];
    w.forEach((r) => r());
  }
}

export const speaker = new Speaker();
