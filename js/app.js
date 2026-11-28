import { esc, uid, takeSentences, cleanForSpeech, extractJSON, computeStreak, fmtDate } from './util.js';
import * as store from './storage.js';
import { chat, chatStream, friendlyError } from './llm.js';
import { PROVIDERS, PROVIDER_IDS, activeKey } from './providers.js';
import * as voice from './voice.js';
import { SCENARIOS, CATEGORIES, customScenario } from './scenarios.js';
import {
  LEVELS, START_MSG, tutorSystem, feedbackSystem, feedbackUser, hintSystem, hintUser, TRANSLATE_SYSTEM,
} from './prompts.js';

const app = document.getElementById('app');
const $ = (sel, root = document) => root.querySelector(sel);

let settings = store.loadSettings();
let run = null; // stato della conversazione in corso (null se non sei in chat)
let renderToken = 0;

// ---------------------------------------------------------------- utilità UI
let toastTimer;
function toast(msg, ms = 3500) {
  const el = $('#toast');
  el.textContent = msg;
  el.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove('show'), ms);
}

function persistSettings() {
  store.saveSettings(settings);
}

// ---------------------------------------------------------------- router
window.addEventListener('hashchange', route);
route();
store.requestPersistence();

function route() {
  const [name, arg] = location.hash.replace(/^#\/?/, '').split('/');
  if (name !== 'chat' && run) teardownChat();
  renderToken++;
  app.onclick = null;
  app.className = '';
  window.scrollTo(0, 0);
  switch (name) {
    case 'chat': return renderChat();
    case 'summary': return renderSummary(arg);
    case 'history': return renderHistory();
    case 'settings': return renderSettings();
    default: return renderHome();
  }
}

// ---------------------------------------------------------------- HOME
async function renderHome() {
  const token = renderToken;
  let sessions = [];
  try { sessions = await store.listSessions(); } catch { /* storage non disponibile */ }
  if (token !== renderToken) return;

  const streak = computeStreak(sessions);
  const banners = [];
  if (!activeKey(settings)) {
    banners.push(`<a class="banner warn" href="#/settings">🔑 Per iniziare inserisci la chiave API di ${esc(PROVIDERS[settings.provider].label)} (o scegli un altro servizio) →</a>`);
  }
  if (!voice.sttSupported) {
    banners.push('<div class="banner">🎙️ Questo browser non supporta il riconoscimento vocale: userai la tastiera. Su Android usa Chrome.</div>');
  }

  app.innerHTML = `
    <header class="top">
      <h1>English Coach</h1>
      <nav>
        <a class="icon" href="#/history" aria-label="Storico">🕘</a>
        <a class="icon" href="#/settings" aria-label="Impostazioni">⚙️</a>
      </nav>
    </header>
    <main class="page">
      ${banners.join('')}
      <section class="stats">
        <div><b>${streak}</b><span>giorni di fila</span></div>
        <div><b>${sessions.length}</b><span>sessioni</span></div>
        <div><b>${esc(settings.level)}</b><span>il tuo livello</span></div>
      </section>
      <section>
        <h2>Livello</h2>
        <div class="chips" id="levels">
          ${Object.entries(LEVELS).map(([k, v]) =>
            `<button class="chip ${k === settings.level ? 'on' : ''}" data-level="${k}">${esc(v.label)}</button>`).join('')}
        </div>
      </section>
      ${CATEGORIES.map((c) => `
        <section>
          <h2>${c.icon} ${esc(c.title)}</h2>
          <div class="cards">
            ${SCENARIOS.filter((s) => s.cat === c.id).map((s) => `
              <button class="card" data-sc="${esc(s.id)}">
                <span class="card-icon">${s.icon}</span>
                <span class="card-text"><b>${esc(s.title)}</b><small>${esc(s.blurb)}</small></span>
              </button>`).join('')}
            ${c.id === 'free' ? `
              <button class="card" id="customBtn">
                <span class="card-icon">✨</span>
                <span class="card-text"><b>Scenario tuo</b><small>Descrivi tu la situazione da simulare</small></span>
              </button>` : ''}
          </div>
        </section>`).join('')}
      <dialog id="dlg">
        <form method="dialog" id="customForm">
          <h3>Il tuo scenario</h3>
          <p class="hint">Descrivi la situazione e chi deve interpretare il tutor. Esempio: "Sono a una cena di lavoro e il tutor è un cliente americano che parla di baseball".</p>
          <textarea id="customText" rows="4" maxlength="400" placeholder="Descrivi lo scenario…"></textarea>
          <div class="row">
            <button type="button" id="customCancel" class="pill ghost">Annulla</button>
            <button type="submit" class="pill">Inizia</button>
          </div>
        </form>
      </dialog>
    </main>`;

  $('#levels').onclick = (e) => {
    const b = e.target.closest('[data-level]');
    if (!b) return;
    settings.level = b.dataset.level;
    persistSettings();
    renderHome();
  };
  app.querySelectorAll('[data-sc]').forEach((b) => {
    b.onclick = () => startSession(SCENARIOS.find((s) => s.id === b.dataset.sc));
  });
  const dlg = $('#dlg');
  $('#customBtn').onclick = () => dlg.showModal();
  $('#customCancel').onclick = () => dlg.close();
  $('#customForm').onsubmit = (e) => {
    e.preventDefault();
    const text = $('#customText').value.trim();
    if (text.length < 5) { toast('Descrivi un po\' meglio la situazione'); return; }
    dlg.close();
    startSession(customScenario(text));
  };
}

function startSession(sc) {
  if (!activeKey(settings)) {
    toast('Inserisci prima la chiave API nelle Impostazioni');
    location.hash = '#/settings';
    return;
  }
  run = {
    session: {
      id: uid(), scenarioId: sc.id, title: sc.title, icon: sc.icon, roleplay: sc.roleplay,
      level: settings.level, startedAt: Date.now(), messages: [], feedback: null,
    },
    status: 'idle', turn: 0, abort: null, listener: null, wake: null, revealed: new Set(),
  };
  location.hash = '#/chat';
}

// ---------------------------------------------------------------- CHAT
function renderChat() {
  if (!run) { location.hash = '#/'; return; }
  const s = run.session;
  app.className = 'chat';
  app.innerHTML = `
    <header class="top">
      <button id="backBtn" class="icon" aria-label="Esci">←</button>
      <div class="title">${esc(s.icon)} ${esc(s.title)}<small>Livello ${esc(s.level)}</small></div>
      <div class="actions">
        <button id="eyeBtn" class="icon" aria-label="Mostra o nascondi il testo del tutor">${settings.showTutorText ? '👁' : '🙈'}</button>
        <button id="endBtn" class="pill small">Termina</button>
      </div>
    </header>
    <div id="msgs" class="msgs" aria-live="polite"></div>
    <div id="hints" class="hints"></div>
    <footer class="dock">
      <div id="status" class="status"></div>
      <div id="interim" class="interim"></div>
      <div class="controls">
        <button id="hintBtn" class="side" aria-label="Suggerimento">💡<span>Aiuto</span></button>
        <button id="micBtn" class="mic idle" aria-label="Parla">🎤</button>
        <button id="kbBtn" class="side" aria-label="Scrivi">⌨️<span>Scrivi</span></button>
      </div>
      <form id="typeForm" class="typeform ${voice.sttSupported ? 'hidden' : ''}">
        <input id="typeInput" autocomplete="off" autocapitalize="sentences" placeholder="Scrivi in inglese…">
        <button class="pill small">Invia</button>
      </form>
    </footer>`;

  renderMsgs();
  setStatus('idle');
  lockScreen();

  $('#backBtn').onclick = () => {
    const turns = s.messages.filter((m) => m.role === 'user').length;
    if (turns === 0 || confirm('Uscire? La conversazione resta nello storico.')) location.hash = '#/';
  };
  $('#endBtn').onclick = endSession;
  $('#eyeBtn').onclick = () => {
    settings.showTutorText = !settings.showTutorText;
    persistSettings();
    $('#eyeBtn').textContent = settings.showTutorText ? '👁' : '🙈';
    run.revealed.clear();
    renderMsgs();
  };
  $('#micBtn').onclick = onMic;
  $('#hintBtn').onclick = onHint;
  $('#kbBtn').onclick = () => {
    $('#typeForm').classList.toggle('hidden');
    $('#typeInput').focus();
  };
  $('#typeForm').onsubmit = (e) => {
    e.preventDefault();
    const input = $('#typeInput');
    const text = input.value.trim();
    if (!text) return;
    input.value = '';
    interrupt();
    handleUserText(text);
  };
  $('#msgs').onclick = onMsgClick;

  if (s.messages.length === 0) tutorTurn();
}

function bubble(m, i) {
  const tutor = m.role === 'assistant';
  const masked = tutor && !settings.showTutorText && !run.revealed.has(i) && !m.streaming;
  const body = masked
    ? '<span class="mask" data-reveal="1">Testo nascosto · tocca per vedere</span>'
    : (esc(m.content) || '<span class="dots">…</span>');
  return `
    <div class="msg ${tutor ? 'tutor' : 'me'}" data-i="${i}">
      <div class="bubble">${body}</div>
      ${tutor && !m.streaming && m.content ? '<div class="msg-actions"><button data-act="play" aria-label="Riascolta">🔊</button><button data-act="tr" aria-label="Traduci in italiano">🇮🇹</button></div>' : ''}
      ${m.it ? `<div class="it">${esc(m.it)}</div>` : ''}
    </div>`;
}

function renderMsgs() {
  const el = $('#msgs');
  if (!el || !run) return;
  el.innerHTML = run.session.messages.map(bubble).join('');
  el.scrollTop = el.scrollHeight;
}

function updateStreamingBubble(m) {
  const el = $('#msgs');
  if (!el || !run) return;
  const node = el.querySelector(`.msg[data-i="${run.session.messages.indexOf(m)}"] .bubble`);
  if (!node) { renderMsgs(); return; }
  if (settings.showTutorText) node.textContent = m.content;
  el.scrollTop = el.scrollHeight;
}

async function onMsgClick(e) {
  if (!run) return;
  const msgEl = e.target.closest('.msg');
  if (!msgEl) return;
  const i = Number(msgEl.dataset.i);
  const m = run.session.messages[i];
  if (!m) return;
  if (e.target.closest('[data-reveal]')) {
    run.revealed.add(i);
    renderMsgs();
    return;
  }
  const act = e.target.closest('[data-act]')?.dataset.act;
  if (act === 'play') {
    voice.speaker.cancel();
    voice.speaker.speak(cleanForSpeech(m.content), { rate: settings.rate, voiceURI: settings.voiceURI });
  } else if (act === 'tr') {
    if (m.it) { delete m.it; renderMsgs(); return; }
    try {
      m.it = (await chat({ settings, system: TRANSLATE_SYSTEM, messages: [{ role: 'user', content: m.content }], maxTokens: 300 })).trim();
      persist();
      if (run) renderMsgs();
    } catch (err) {
      toast(friendlyError(err));
    }
  }
}

function setStatus(st, msg) {
  if (!run) return;
  run.status = st;
  const el = $('#status');
  const mic = $('#micBtn');
  if (!el || !mic) return;
  const labels = {
    idle: 'Tocca il microfono e parla',
    listening: 'Ti ascolto… tocca di nuovo per inviare',
    thinking: 'Sto pensando…',
    speaking: 'Il tutor sta parlando… tocca il microfono per interromperlo',
  };
  el.textContent = msg || labels[st];
  mic.className = `mic ${st}`;
  mic.textContent = st === 'listening' ? '⏹' : '🎤';
}

function snapshot() {
  const s = run.session;
  return { ...s, messages: s.messages.filter((m) => m.content && m.content.trim()).map(({ role, content, it }) => ({ role, content, ...(it ? { it } : {}) })) };
}
function persist() {
  if (!run) return;
  const snap = snapshot();
  if (snap.messages.some((m) => m.role === 'user')) store.saveSession(snap).catch(() => {});
}

// Ferma tutto ciò che è in corso (risposta, voce, microfono) senza uscire dalla chat.
function interrupt() {
  if (!run) return;
  run.turn++;
  run.abort?.abort();
  voice.speaker.cancel();
  if (run.listener) {
    const l = run.listener;
    run.listener = null;
    l.abort();
  }
  const s = run.session;
  s.messages.forEach((m) => { m.streaming = false; });
  s.messages = s.messages.filter((m) => m.role === 'user' || (m.content && m.content.trim()));
}

function onMic() {
  if (!run) return;
  if (run.status === 'listening') { run.listener?.stop(); return; }
  if (run.status === 'thinking') return;
  if (run.status === 'speaking') { interrupt(); renderMsgs(); }
  startListening();
}

function startListening() {
  if (!run) return;
  if (!voice.sttSupported) {
    toast('Riconoscimento vocale non supportato: usa la tastiera');
    $('#typeForm')?.classList.remove('hidden');
    setStatus('idle');
    return;
  }
  voice.speaker.cancel();
  const l = voice.createListener({
    lang: 'en-US',
    silenceMs: settings.silenceMs,
    onText: (t) => { if (run?.listener === l) $('#interim').textContent = t; },
    onDone: (t) => {
      if (run?.listener !== l) return;
      run.listener = null;
      $('#interim').textContent = '';
      handleUserText(t);
    },
    onError: (code) => {
      if (run?.listener !== l) return;
      const msgs = {
        'not-allowed': 'Permesso al microfono negato: abilitalo dalle impostazioni del sito in Chrome.',
        'service-not-allowed': 'Il riconoscimento vocale non è permesso su questo dispositivo.',
        'audio-capture': 'Microfono non disponibile.',
        network: 'Il riconoscimento vocale richiede una connessione a internet.',
      };
      toast(msgs[code] || `Errore microfono (${code})`, 5000);
    },
  });
  run.listener = l;
  l.start();
  setStatus('listening');
}

async function handleUserText(text) {
  if (!run) return;
  text = (text || '').trim();
  if (!text) { setStatus('idle'); return; }
  run.session.messages.push({ role: 'user', content: text });
  $('#hints').innerHTML = '';
  renderMsgs();
  persist();
  await tutorTurn();
}

async function tutorTurn() {
  const R = run;
  if (!R) return;
  const tok = ++R.turn;
  const s = R.session;
  setStatus('thinking');
  $('#hints').innerHTML = '';

  const apiMessages = [
    { role: 'user', content: START_MSG },
    ...s.messages.filter((m) => !m.streaming && m.content && m.content.trim()).map((m) => ({ role: m.role, content: m.content })),
  ];
  const msg = { role: 'assistant', content: '', streaming: true };
  s.messages.push(msg);
  renderMsgs();

  const ctrl = new AbortController();
  R.abort = ctrl;
  let buf = '';
  let spoke = false;
  const say = (t) => {
    const c = cleanForSpeech(t);
    if (!c) return;
    voice.speaker.speak(c, { rate: settings.rate, voiceURI: settings.voiceURI });
    if (!spoke) { spoke = true; if (run === R && R.turn === tok) setStatus('speaking'); }
  };

  let error = null;
  let aborted = false;
  try {
    await chatStream(
      { settings, system: tutorSystem(s.roleplay, s.level), messages: apiMessages, maxTokens: 300, signal: ctrl.signal },
      (d) => {
        if (run !== R || R.turn !== tok) return;
        msg.content += d;
        buf += d;
        updateStreamingBubble(msg);
        const r = takeSentences(buf);
        r.sentences.forEach(say);
        buf = r.rest;
      },
    );
    if (run === R && R.turn === tok && buf.trim()) say(buf);
  } catch (e) {
    if (e.name === 'AbortError') aborted = true;
    else error = e;
  }

  msg.streaming = false;
  const idx = s.messages.indexOf(msg);
  if (idx >= 0 && !msg.content.trim()) s.messages.splice(idx, 1);
  if (run !== R) return;
  renderMsgs();
  persist();
  if (aborted || R.turn !== tok) return;

  if (error) {
    voice.speaker.cancel();
    setStatus('idle', friendlyError(error));
    $('#hints').innerHTML = '<button id="retryBtn" class="pill">↻ Riprova</button>';
    $('#retryBtn').onclick = () => tutorTurn();
    return;
  }

  await voice.speaker.idle();
  if (run !== R || R.turn !== tok) return;
  setStatus('idle');
  if (settings.autoListen && voice.sttSupported) startListening();
}

async function onHint() {
  if (!run || run.status === 'thinking') return;
  const R = run;
  const box = $('#hints');
  box.innerHTML = '<div class="hint-loading">Cerco un suggerimento…</div>';
  try {
    const out = await chat({
      settings,
      system: hintSystem(R.session.level),
      messages: [{ role: 'user', content: hintUser(R.session.messages) }],
      maxTokens: 400,
    });
    if (run !== R) return;
    const j = extractJSON(out);
    const list = (j.suggestions || []).slice(0, 2);
    box.innerHTML = list.map((x, i) => `
      <button class="suggest" data-i="${i}">
        <b>${esc(x.en)}</b><small>${esc(x.it)}</small><span>🔊 tocca per ascoltare</span>
      </button>`).join('');
    box.onclick = (e) => {
      const b = e.target.closest('.suggest');
      if (!b) return;
      const x = list[Number(b.dataset.i)];
      interrupt();
      voice.speaker.speak(x.en, { rate: settings.rate, voiceURI: settings.voiceURI });
      setStatus('idle');
    };
  } catch (e) {
    box.innerHTML = '';
    toast(friendlyError(e));
  }
}

async function lockScreen() {
  try {
    if (run && 'wakeLock' in navigator) run.wake = await navigator.wakeLock.request('screen');
  } catch { /* non supportato o negato */ }
}

function teardownChat() {
  if (!run) return;
  interrupt();
  try { run.wake?.release(); } catch { /* niente */ }
  persist();
  run = null;
}

async function endSession() {
  if (!run) return;
  const s = snapshot();
  const turns = s.messages.filter((m) => m.role === 'user').length;
  teardownChat();
  if (turns === 0) { location.hash = '#/'; return; }

  app.innerHTML = '<main class="center"><div class="spinner"></div><p>Preparo il tuo feedback…</p></main>';
  try {
    s.feedback = await generateFeedback(s);
  } catch (e) {
    toast(`Feedback non riuscito: ${friendlyError(e)}`, 5000);
  }
  s.endedAt = Date.now();
  await store.saveSession(s).catch(() => {});
  if (location.hash === '#/chat') location.hash = `#/summary/${s.id}`;
}

// I modelli più piccoli (piani gratuiti) a volte sbagliano il JSON: un secondo tentativo risolve quasi sempre.
async function generateFeedback(s) {
  let lastErr;
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const out = await chat({
        settings,
        system: feedbackSystem(s.level, s.title),
        messages: [{ role: 'user', content: feedbackUser(s.messages) }],
        maxTokens: 1800,
      });
      const j = extractJSON(out);
      if (!j || typeof j !== 'object' || typeof j.summary !== 'string') throw new Error('Feedback incompleto dal modello');
      return j;
    } catch (e) {
      lastErr = e;
      if (e.status) throw e; // errori di rete/chiave/limiti: inutile riprovare subito
    }
  }
  throw lastErr;
}

// ---------------------------------------------------------------- RIEPILOGO
async function renderSummary(id) {
  const token = renderToken;
  const s = await store.getSession(id).catch(() => null);
  if (token !== renderToken) return;
  if (!s) { location.hash = '#/'; return; }
  const f = s.feedback;
  const arr = (x) => (Array.isArray(x) ? x : []);

  const scoreRow = (label, v) => {
    const n = Math.max(0, Math.min(10, Number(v) || 0));
    return `<div class="score"><span>${label}</span><div class="bar"><i data-w="${n * 10}"></i></div><b>${n}/10</b></div>`;
  };

  app.innerHTML = `
    <header class="top">
      <a class="icon" href="#/" aria-label="Home">←</a>
      <div class="title">${esc(s.icon || '💬')} ${esc(s.title)}<small>${esc(fmtDate(s.startedAt))} · ${esc(s.level)}</small></div>
      <span></span>
    </header>
    <main class="page summary">
      ${f ? `
        <section class="panel">
          <p>${esc(f.summary)}</p>
          ${f.scores ? `<div class="scores">${scoreRow('Fluidità', f.scores.fluency)}${scoreRow('Grammatica', f.scores.grammar)}${scoreRow('Vocabolario', f.scores.vocabulary)}</div>` : ''}
        </section>
        ${arr(f.strengths).length ? `<section><h2>👍 Cosa è andato bene</h2><ul class="plain">${arr(f.strengths).map((x) => `<li>${esc(x)}</li>`).join('')}</ul></section>` : ''}
        ${arr(f.corrections).length ? `<section><h2>✏️ Da correggere</h2>${arr(f.corrections).map((c) => `
          <div class="corr">
            <div class="bad">${esc(c.original)}</div>
            <div class="good">${esc(c.better)}<button class="say" data-say="${esc(c.better)}" aria-label="Ascolta">🔊</button></div>
            <small>${esc(c.why)}</small>
          </div>`).join('')}</section>` : ''}
        ${arr(f.vocab).length ? `<section><h2>📚 Parole ed espressioni utili</h2>${arr(f.vocab).map((v) => `
          <div class="vocab">
            <div><b>${esc(v.en)}</b> <button class="say" data-say="${esc(v.en)}" aria-label="Ascolta">🔊</button> <span class="muted">— ${esc(v.it)}</span></div>
            <small>${esc(v.example)}</small>
          </div>`).join('')}</section>` : ''}
        ${arr(f.next_steps).length ? `<section><h2>🎯 Prossimi passi</h2><ul class="plain">${arr(f.next_steps).map((x) => `<li>${esc(x)}</li>`).join('')}</ul></section>` : ''}
      ` : `
        <section class="panel">
          <p>Il feedback non è stato generato per questa sessione.</p>
          <button id="fbBtn" class="pill">Genera feedback</button>
        </section>`}
      <details class="panel">
        <summary>Trascrizione (${s.messages.length} messaggi)</summary>
        ${s.messages.map((m) => `<p class="tr ${m.role === 'user' ? 'me' : ''}"><b>${m.role === 'user' ? 'Tu' : 'Tutor'}:</b> ${esc(m.content)}</p>`).join('')}
      </details>
      <div class="row">
        <button id="againBtn" class="pill ghost">Rifai questo scenario</button>
        <a class="pill" href="#/">Nuova sessione</a>
      </div>
    </main>`;

  // larghezza delle barre impostata da JS, così la CSP può vietare gli stili inline
  app.querySelectorAll('.bar i').forEach((i) => { i.style.width = `${Number(i.dataset.w) || 0}%`; });

  app.onclick = (e) => {
    const b = e.target.closest('[data-say]');
    if (b) {
      voice.speaker.cancel();
      voice.speaker.speak(b.dataset.say, { rate: settings.rate, voiceURI: settings.voiceURI });
    }
  };
  $('#againBtn').onclick = () => startSession({ id: s.scenarioId, title: s.title, icon: s.icon, roleplay: s.roleplay });
  const fb = $('#fbBtn');
  if (fb) {
    fb.onclick = async () => {
      fb.disabled = true;
      fb.textContent = 'Genero…';
      try {
        s.feedback = await generateFeedback(s);
        await store.saveSession(s);
        renderSummary(id);
      } catch (e) {
        toast(friendlyError(e), 5000);
        fb.disabled = false;
        fb.textContent = 'Riprova';
      }
    };
  }
}

// ---------------------------------------------------------------- STORICO
async function renderHistory() {
  const token = renderToken;
  const sessions = await store.listSessions().catch(() => []);
  if (token !== renderToken) return;
  app.innerHTML = `
    <header class="top">
      <a class="icon" href="#/" aria-label="Home">←</a>
      <div class="title">Storico</div>
      <span></span>
    </header>
    <main class="page">
      ${sessions.length === 0 ? '<p class="muted center-text">Nessuna sessione ancora. Inizia dalla home!</p>' : ''}
      <div class="list">
        ${sessions.map((s) => `
          <div class="item">
            <a href="#/summary/${esc(s.id)}">
              <span class="card-icon">${esc(s.icon || '💬')}</span>
              <span class="card-text"><b>${esc(s.title)}</b><small>${esc(fmtDate(s.startedAt))} · ${esc(s.level)} · ${s.messages.filter((m) => m.role === 'user').length} tuoi interventi${s.feedback ? '' : ' · senza feedback'}</small></span>
            </a>
            <button class="icon danger" data-del="${esc(s.id)}" aria-label="Elimina">🗑</button>
          </div>`).join('')}
      </div>
    </main>`;
  app.onclick = async (e) => {
    const b = e.target.closest('[data-del]');
    if (!b) return;
    if (!confirm('Eliminare questa sessione?')) return;
    await store.deleteSession(b.dataset.del).catch(() => {});
    renderHistory();
  };
}

// ---------------------------------------------------------------- IMPOSTAZIONI
function renderSettings() {
  const sel = (v, cur) => (String(v) === String(cur) ? 'selected' : '');
  const P = PROVIDERS[settings.provider];
  app.innerHTML = `
    <header class="top">
      <a class="icon" href="#/" aria-label="Home">←</a>
      <div class="title">Impostazioni</div>
      <span></span>
    </header>
    <main class="page settings">
      <label>Servizio AI del tutor
        <select id="provider">${PROVIDER_IDS.map((id) => `<option value="${id}" ${sel(id, settings.provider)}>${esc(PROVIDERS[id].label)} · ${esc(PROVIDERS[id].badge)}</option>`).join('')}</select>
      </label>
      <p class="hint">Se hai un abbonamento API a Claude scegli Claude; altrimenti usa Groq o Gemini, gratuiti. Puoi cambiare quando vuoi: ogni servizio ricorda la sua chiave.</p>

      <label>Chiave API · ${esc(P.label)}
        <input id="apiKey" type="password" autocomplete="off" spellcheck="false" placeholder="${esc(P.keyPlaceholder)}" value="${esc(settings.keys[P.id])}">
      </label>
      <label class="inline"><input type="checkbox" id="showKey"> Mostra la chiave</label>
      <p class="hint">Non hai ancora una chiave? Creala qui: <a class="lnk" href="${esc(P.keyUrl)}" target="_blank" rel="noopener noreferrer">${esc(P.keyUrl.replace('https://', ''))}</a>. Resta solo su questo telefono e viene inviata soltanto a ${esc(P.label)}.</p>

      <label>Modello
        <input id="model" list="models" autocomplete="off" spellcheck="false" value="${esc(settings.models[P.id])}">
        <datalist id="models">${P.models.map((m) => `<option value="${esc(m)}">`).join('')}</datalist>
      </label>
      <p class="hint">${esc(P.modelHint)}</p>
      <p class="hint">🔒 ${esc(P.privacy)}</p>

      <label>Livello
        <select id="level">${Object.entries(LEVELS).map(([k, v]) => `<option value="${k}" ${sel(k, settings.level)}>${esc(v.label)}</option>`).join('')}</select>
      </label>

      <label>Voce del tutor
        <select id="voiceURI"><option value="">Predefinita del telefono</option></select>
      </label>
      <label>Velocità della voce: <b id="rateVal">${settings.rate}</b>
        <input type="range" id="rate" min="0.6" max="1.3" step="0.05" value="${settings.rate}">
      </label>
      <button id="testVoice" class="pill ghost">🔊 Prova la voce</button>

      <label>Invio automatico dopo il silenzio
        <select id="silenceMs">
          <option value="0" ${sel(0, settings.silenceMs)}>Mai (tocco io il microfono per inviare)</option>
          <option value="2000" ${sel(2000, settings.silenceMs)}>Dopo 2 secondi</option>
          <option value="3000" ${sel(3000, settings.silenceMs)}>Dopo 3 secondi</option>
          <option value="5000" ${sel(5000, settings.silenceMs)}>Dopo 5 secondi</option>
        </select>
      </label>
      <label class="inline"><input type="checkbox" id="autoListen" ${settings.autoListen ? 'checked' : ''}> Riattiva il microfono quando il tutor finisce</label>
      <label class="inline"><input type="checkbox" id="showTutorText" ${settings.showTutorText ? 'checked' : ''}> Mostra il testo del tutor (spegnilo per allenare l'ascolto)</label>

      ${P.id === 'anthropic' ? `
      <details>
        <summary>Avanzate</summary>
        <label>Indirizzo API (solo Claude)
          <input id="baseUrl" autocomplete="off" spellcheck="false" value="${esc(settings.baseUrl)}">
        </label>
        <p class="hint">Lascia quello predefinito. Servirà se un giorno userai un tuo server intermedio che custodisce la chiave (andrà aggiunto anche alla CSP in index.html).</p>
      </details>` : ''}

      <button id="testApi" class="pill">Prova la connessione</button>
      <div id="testRes" class="hint"></div>

      <h2>Dati</h2>
      <div class="row">
        <button id="exportBtn" class="pill ghost">Esporta storico</button>
        <button id="wipeBtn" class="pill danger">Cancella storico</button>
      </div>
      <p class="hint">Privacy: storico, chiavi e impostazioni restano sul telefono. Il riconoscimento vocale di Chrome su Android invia l'audio al servizio vocale di Google; il testo delle conversazioni va al servizio AI che scegli.</p>
    </main>`;

  const bindText = (id, key, parse = (v) => v) => {
    $('#' + id).addEventListener('input', (e) => { settings[key] = parse(e.target.value); persistSettings(); });
  };
  $('#provider').addEventListener('change', (e) => {
    settings.provider = e.target.value;
    persistSettings();
    renderSettings();
  });
  $('#apiKey').addEventListener('input', (e) => { settings.keys[P.id] = e.target.value.trim(); persistSettings(); });
  $('#model').addEventListener('input', (e) => { settings.models[P.id] = e.target.value.trim(); persistSettings(); });
  $('#baseUrl')?.addEventListener('input', (e) => { settings.baseUrl = e.target.value.trim(); persistSettings(); });
  bindText('level', 'level');
  bindText('voiceURI', 'voiceURI');
  bindText('silenceMs', 'silenceMs', Number);
  $('#rate').addEventListener('input', (e) => {
    settings.rate = Number(e.target.value);
    $('#rateVal').textContent = settings.rate;
    persistSettings();
  });
  ['autoListen', 'showTutorText'].forEach((k) => {
    $('#' + k).addEventListener('change', (e) => { settings[k] = e.target.checked; persistSettings(); });
  });
  $('#showKey').onchange = (e) => { $('#apiKey').type = e.target.checked ? 'text' : 'password'; };

  voice.whenVoicesReady((voices) => {
    const el = $('#voiceURI');
    if (!el) return;
    el.innerHTML = '<option value="">Predefinita del telefono</option>' +
      voices.map((v) => `<option value="${esc(v.voiceURI)}" ${v.voiceURI === settings.voiceURI ? 'selected' : ''}>${esc(v.name)} (${esc(v.lang)})</option>`).join('');
  });
  $('#testVoice').onclick = () => {
    voice.speaker.cancel();
    voice.speaker.speak('Hi! This is how I sound. Ready to practice some English?', { rate: settings.rate, voiceURI: settings.voiceURI });
  };

  $('#testApi').onclick = async () => {
    const out = $('#testRes');
    out.textContent = 'Provo…';
    try {
      const r = await chat({ settings, system: 'Reply with one short word.', messages: [{ role: 'user', content: 'Say OK' }], maxTokens: 10 });
      out.textContent = `✅ Funziona (risposta: ${r.trim() || 'ok'})`;
    } catch (e) {
      out.textContent = `❌ ${friendlyError(e)}`;
    }
  };

  $('#exportBtn').onclick = async () => {
    const data = await store.listSessions().catch(() => []);
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'english-coach-storico.json';
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  };
  $('#wipeBtn').onclick = async () => {
    if (confirm('Cancellare tutto lo storico delle sessioni? Non si può annullare.')) {
      await store.clearSessions().catch(() => {});
      toast('Storico cancellato');
    }
  };
}

// ---------------------------------------------------------------- service worker
if ('serviceWorker' in navigator && location.protocol !== 'file:') {
  navigator.serviceWorker.register('sw.js').catch(() => {});
}
