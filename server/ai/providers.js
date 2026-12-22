// Motor de IA multi-provedor. Quase todos expõem API compatível com OpenAI (chat/completions);
// a Anthropic usa a Messages API própria. Modelos podem ser listados ao vivo pelo endpoint /models.

const PROVIDERS = {
  anthropic: { label: 'Claude (Anthropic)', kind: 'anthropic', baseUrl: 'https://api.anthropic.com/v1', model: 'claude-sonnet-5-5', env: 'ANTHROPIC_API_KEY', keyUrl: 'https://console.anthropic.com/settings/keys' },
  openai: { label: 'OpenAI (ChatGPT)', kind: 'openai', baseUrl: 'https://api.openai.com/v1', model: 'gpt-5', env: 'OPENAI_API_KEY', keyUrl: 'https://platform.openai.com/api-keys', json: true },
  gemini: { label: 'Google Gemini', kind: 'openai', baseUrl: 'https://generativelanguage.googleapis.com/v1beta/openai', model: 'gemini-2.5-flash', env: 'GEMINI_API_KEY', keyUrl: 'https://aistudio.google.com/apikey', json: true },
  openrouter: { label: 'OpenRouter', kind: 'openai', baseUrl: 'https://openrouter.ai/api/v1', model: 'anthropic/claude-sonnet-4.5', env: 'OPENROUTER_API_KEY', keyUrl: 'https://openrouter.ai/settings/keys', json: true },
  llama: { label: 'Llama (Meta / Groq / Ollama)', kind: 'openai', baseUrl: 'https://api.llama.com/compat/v1', model: 'Llama-4-Maverick-17B-128E-Instruct-FP8', env: 'LLAMA_API_KEY', keyUrl: 'https://llama.developer.meta.com/', editableBaseUrl: true, json: false },
  grok: { label: 'Grok (xAI)', kind: 'openai', baseUrl: 'https://api.x.ai/v1', model: 'grok-4', env: 'XAI_API_KEY', keyUrl: 'https://console.x.ai/', json: true },
  deepseek: { label: 'DeepSeek', kind: 'openai', baseUrl: 'https://api.deepseek.com/v1', model: 'deepseek-chat', env: 'DEEPSEEK_API_KEY', keyUrl: 'https://platform.deepseek.com/api_keys', json: true },
};

function httpError(provider, status, text) {
  let msg = text;
  try { const j = JSON.parse(text); msg = j.error?.message || j.error?.type || j.message || j.detail || text; } catch {}
  const e = new Error(`${PROVIDERS[provider]?.label || provider}: erro ${status} — ${String(msg).slice(0, 300)}`);
  e.status = status >= 500 ? 502 : 400;
  return e;
}

async function chat(cfg, { system, user, json = true, maxTokens = 16000, timeoutMs = 240000 }) {
  const p = PROVIDERS[cfg.provider];
  if (!p) throw new Error('Provedor de IA desconhecido: ' + cfg.provider);
  if (!cfg.apiKey && !(cfg.provider === 'llama' && /localhost|127\.0\.0\.1/.test(cfg.baseUrl || ''))) throw new Error(`Chave de API do ${p.label} não configurada`);
  const base = (cfg.baseUrl || p.baseUrl).replace(/\/$/, '');
  const model = cfg.model || p.model;
  const signal = AbortSignal.timeout(timeoutMs);

  if (p.kind === 'anthropic') {
    const r = await fetch(base + '/messages', {
      method: 'POST', signal,
      headers: { 'content-type': 'application/json', 'x-api-key': cfg.apiKey, 'anthropic-version': '2023-06-01' },
      body: JSON.stringify({ model, max_tokens: maxTokens, system, messages: [{ role: 'user', content: user }] }),
    });
    const t = await r.text(); if (!r.ok) throw httpError(cfg.provider, r.status, t);
    const j = JSON.parse(t);
    return { text: (j.content || []).map((c) => c.text || '').join(''), model: j.model || model, usage: j.usage };
  }

  const headers = { 'content-type': 'application/json' };
  if (cfg.apiKey) headers.authorization = 'Bearer ' + cfg.apiKey;
  if (cfg.provider === 'openrouter') Object.assign(headers, { 'HTTP-Referer': process.env.BASE_URL || 'https://scormhub.local', 'X-Title': 'ScormHub' });
  const body = { model, messages: [{ role: 'system', content: system }, { role: 'user', content: user }] };
  // Modelos de raciocínio da OpenAI usam max_completion_tokens; os demais, max_tokens
  if (cfg.provider === 'openai') body.max_completion_tokens = maxTokens; else body.max_tokens = Math.min(maxTokens, cfg.provider === 'deepseek' ? 8192 : maxTokens);
  const send = async (withJson) => fetch(base + '/chat/completions', { method: 'POST', signal, headers, body: JSON.stringify(withJson ? { ...body, response_format: { type: 'json_object' } } : body) });
  let r = await send(json && p.json !== false);
  let t = await r.text();
  if (!r.ok && r.status === 400 && json && p.json !== false && /response_format|json/i.test(t)) { r = await send(false); t = await r.text(); }
  if (!r.ok) throw httpError(cfg.provider, r.status, t);
  const j = JSON.parse(t);
  const msg = j.choices?.[0]?.message || {};
  const text = typeof msg.content === 'string' ? msg.content : (msg.content || []).map((c) => c.text || '').join('');
  return { text, model: j.model || model, usage: j.usage };
}

async function listModels(cfg) {
  const p = PROVIDERS[cfg.provider];
  const base = (cfg.baseUrl || p.baseUrl).replace(/\/$/, '');
  const headers = p.kind === 'anthropic' ? { 'x-api-key': cfg.apiKey, 'anthropic-version': '2023-06-01' } : cfg.apiKey ? { authorization: 'Bearer ' + cfg.apiKey } : {};
  const r = await fetch(base + '/models' + (p.kind === 'anthropic' ? '?limit=100' : ''), { headers, signal: AbortSignal.timeout(20000) });
  const t = await r.text(); if (!r.ok) throw httpError(cfg.provider, r.status, t);
  const j = JSON.parse(t);
  const list = (j.data || j.models || []).map((m) => ({ id: String(m.id || m.name || '').replace(/^models\//, ''), name: m.display_name || m.name || m.id }));
  return list.filter((m) => m.id).sort((a, b) => a.id.localeCompare(b.id));
}

async function testConnection(cfg) {
  const t0 = Date.now();
  const r = await chat(cfg, { system: 'Responda apenas com JSON.', user: 'Responda exatamente {"ok":true}', json: true, maxTokens: 200, timeoutMs: 60000 });
  return { ok: true, model: r.model, ms: Date.now() - t0, reply: r.text.slice(0, 120) };
}

module.exports = { PROVIDERS, chat, listModels, testConnection };
