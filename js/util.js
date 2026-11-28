// Piccole funzioni di utilità, senza dipendenze dal DOM (testabili in Node).

export function esc(s) {
  return String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

export function uid() {
  return Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
}

// Estrae le frasi complete da un buffer di testo in streaming.
// Una frase è "completa" solo se dopo la punteggiatura c'è uno spazio:
// il resto resta nel buffer finché non arriva altro testo (o finché non lo svuotiamo a fine stream).
export function takeSentences(buf) {
  const sentences = [];
  let rest = buf;
  const re = /^([\s\S]*?[.!?…]+["')\]]*)\s+/;
  let m;
  while ((m = re.exec(rest))) {
    sentences.push(m[1].trim());
    rest = rest.slice(m[0].length);
  }
  return { sentences, rest };
}

// Il testo viene letto ad alta voce: via markdown e simboli che la sintesi vocale pronuncerebbe male.
// I modelli più piccoli ogni tanto aggiungono emoji, azioni tra asterischi *smiles* o note tra parentesi.
export function cleanForSpeech(t) {
  return String(t || '')
    .replace(/\*\*([^*\n]+)\*\*/g, '$1') // grassetto: si legge il testo
    .replace(/\*[^*\n]{1,60}\*/g, ' ') // *azioni*: non si leggono
    .replace(/\([^)\n]{1,80}\)/g, ' ')
    .replace(/\p{Extended_Pictographic}/gu, '')
    .replace(/[*_`#>~]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

// Estrae un oggetto JSON da una risposta del modello, anche se circondato da testo o da ```.
export function extractJSON(text) {
  const a = text.indexOf('{');
  const b = text.lastIndexOf('}');
  if (a < 0 || b <= a) throw new Error('Risposta non valida dal modello');
  return JSON.parse(text.slice(a, b + 1));
}

export function dayKey(ts) {
  const d = new Date(ts);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

// Giorni consecutivi con almeno una sessione. Se oggi non hai ancora praticato, la serie non si interrompe.
export function computeStreak(sessions) {
  const days = new Set(sessions.map((s) => dayKey(s.startedAt)));
  const d = new Date();
  if (!days.has(dayKey(d))) d.setDate(d.getDate() - 1);
  let n = 0;
  while (days.has(dayKey(d))) {
    n++;
    d.setDate(d.getDate() - 1);
  }
  return n;
}

export function fmtDate(ts) {
  return new Date(ts).toLocaleString('it-IT', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
}
