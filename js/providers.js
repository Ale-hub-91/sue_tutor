// Elenco dei servizi LLM supportati. Solo dati: nessuna chiave qui dentro.
// Per aggiungerne uno: nuova voce qui + un adattatore in llm.js + il dominio nella CSP di index.html.

export const PROVIDERS = {
  anthropic: {
    id: 'anthropic',
    label: 'Claude (Anthropic)',
    badge: 'A pagamento',
    keyUrl: 'https://console.anthropic.com/settings/keys',
    keyPlaceholder: 'sk-ant-…',
    defaultModel: 'claude-haiku-5-5',
    models: ['claude-haiku-5-5', 'claude-sonnet-5-5'],
    modelHint: 'Haiku è il più veloce ed economico: ideale per conversare. Sonnet è più sfumato, ma più lento e costoso.',
    privacy: 'I testi delle conversazioni vengono inviati ad Anthropic secondo i termini dell\'API. Imposta un limite di spesa mensile sulla console.',
  },
  groq: {
    id: 'groq',
    label: 'Groq',
    badge: 'Gratis',
    keyUrl: 'https://console.groq.com/keys',
    keyPlaceholder: 'gsk_…',
    defaultModel: 'llama-3.3-70b-versatile',
    models: ['llama-3.3-70b-versatile', 'llama-3.1-8b-instant', 'openai/gpt-oss-120b', 'openai/gpt-oss-20b'],
    modelHint: 'Molto veloce, ottimo per conversare. Il piano gratuito ha limiti giornalieri: se compare "limite raggiunto" riprova più tardi o cambia modello.',
    privacy: 'I testi delle conversazioni vengono inviati a Groq.',
  },
  gemini: {
    id: 'gemini',
    label: 'Google Gemini',
    badge: 'Gratis',
    keyUrl: 'https://aistudio.google.com/apikey',
    keyPlaceholder: 'AIza…',
    defaultModel: 'gemini-3.5-flash-lite',
    models: ['gemini-3.5-flash-lite', 'gemini-3.6-flash', 'gemini-3.1-flash-lite'],
    modelHint: 'I modelli "flash-lite" sono i più rapidi. Il feedback finale è spesso più curato con i modelli "flash".',
    privacy: 'Nel piano gratuito Google può usare i testi inviati per migliorare i suoi prodotti: non pronunciare dati personali o riservati. Controlla le condizioni attuali di Google.',
  },
};

export const PROVIDER_IDS = Object.keys(PROVIDERS);

export function activeKey(settings) {
  return String(settings?.keys?.[settings?.provider] || '').trim();
}

export function activeModel(settings) {
  const p = PROVIDERS[settings?.provider];
  return String(settings?.models?.[settings?.provider] || p?.defaultModel || '').trim();
}
