// Lets the same investigation run on Google's Gemini API, which has a free tier.
// Translates the agent's message format to generateContent and back. Nothing else in the app knows.
const BASE = 'https://generativelanguage.googleapis.com';
// Tried in order when GEMINI_MODEL is not set, because free models and quotas change.
const MODELS = ['gemini-3.5-flash', 'gemini-2.5-flash', 'gemini-3.1-flash-lite'];
const SEARCH_MODELS = ['gemini-2.5-flash', 'gemini-2.5-flash-lite'];
const raw = new WeakMap(); // assistant content -> exact parts Gemini sent, including thought signatures
const sleep = ms => new Promise(r => setTimeout(r, ms));

function toContents(messages) {
  const names = new Map();
  return messages.map(m => {
    if (m.role === 'assistant') {
      m.content.forEach(b => b.type === 'tool_use' && names.set(b.id, b));
      return { role: 'model', parts: raw.get(m.content) };
    }
    return { role: 'user', parts: m.content.map(b => {
      if (b.type === 'text') return { text: b.text };
      const call = names.get(b.tool_use_id);
      return { functionResponse: { ...(call.native_id ? { id: call.native_id } : {}), name: call.name, response: b.is_error ? { error: b.content } : { result: b.content } } };
    }) };
  });
}

async function post(model, body, { apiKey, baseUrl = BASE, deadline, timeout = 60_000 }) {
  const res = await fetch(`${baseUrl}/v1beta/models/${encodeURIComponent(model)}:generateContent`, {
    method: 'POST', headers: { 'content-type': 'application/json', 'x-goog-api-key': apiKey },
    body: JSON.stringify(body), signal: AbortSignal.timeout(Math.max(1000, Math.min(deadline - Date.now(), timeout))),
  });
  if (res.ok) return { data: await res.json() };
  const detail = await res.text();
  return { status: res.status, detail, daily: /PerDay/i.test(detail), retry: Math.min(65, +(detail.match(/"retryDelay":\s*"([\d.]+)s/)?.[1] || 0)) };
}

// state.model is fixed after the first answer: thought signatures belong to the model that made them.
export async function callGemini(body, opts, state) {
  const request = {
    systemInstruction: { parts: body.system.map(s => ({ text: s.text })) },
    contents: toContents(body.messages),
    tools: [{ functionDeclarations: body.tools.map(t => ({ name: t.name, description: t.description, parametersJsonSchema: t.input_schema })) }],
    generationConfig: { maxOutputTokens: 32_768 },
  };
  const models = state.model ? [state.model] : opts.model ? [opts.model] : MODELS;
  // The first request is small, so a slow answer means a busy model: give up on it early and try the next.
  // Later requests can include writing the whole guide, so they get longer.
  const timeout = (state.model ? 150_000 : 45_000) * (opts.timeoutScale ?? 1);
  let last;
  for (const model of models) {
    let slow = 0;
    for (let attempt = 0; attempt < 4; attempt++) {
      if (opts.deadline - Date.now() < 1000) throw new Error('The investigation ran out of time.');
      try { last = await post(model, request, { ...opts, timeout }); } catch (e) {
        last = { status: 0, detail: e.message, timedOut: e.name === 'TimeoutError' };
        if (last.timedOut) {
          console.error('gemini', model, `no answer in ${timeout / 1000}s`);
          opts.onSlow?.();
          if (++slow >= (state.model || models.length === 1 ? 2 : 1)) break;
          continue;
        }
      }
      if (last.data) {
        state.model = model;
        const c = last.data.candidates?.[0], parts = c?.content?.parts?.length ? c.content.parts : [{ text: '(no answer)' }];
        const content = parts.filter(p => !p.thought).map((p, i) => p.functionCall
          ? { type: 'tool_use', id: p.functionCall.id || `call_${body.messages.length}_${i}`, native_id: p.functionCall.id, name: p.functionCall.name, input: p.functionCall.args || {} }
          : { type: 'text', text: p.text || '' });
        raw.set(content, parts);
        return { content, stop_reason: c?.finishReason === 'MAX_TOKENS' ? 'max_tokens' : 'end_turn' };
      }
      console.error('gemini', model, last.status, last.detail.slice(0, 300));
      if (last.status === 404 || (last.status === 429 && last.daily)) break;       // next model, if we may still switch
      if (last.status !== 429 && last.status !== 0 && last.status < 500) break;
      const wait = (last.retry ? last.retry + 1 : 4 * 2 ** attempt) * 1000 * (opts.waitScale ?? 1);
      if (last.status === 429) opts.onWait?.(Math.ceil(wait / 1000));
      if (Date.now() + wait > opts.deadline) break;
      await sleep(wait);
    }
    if (last.status >= 400 && last.status < 500 && last.status !== 404 && last.status !== 429) break;
  }
  if (/API.?key/i.test(last.detail) && [400, 401, 403].includes(last.status)) throw new Error('The server\'s Gemini API key was rejected.');
  if (last.status === 429) throw new Error(last.daily ? 'Today\'s free Gemini quota is used up. It resets at midnight Pacific time.' : 'Gemini is rate limited right now. Try again in a minute.');
  if (last.timedOut) throw new Error('Gemini is very slow right now and did not answer. Try again in a few minutes.');
  if (last.status >= 500) throw new Error('Gemini is overloaded right now. Try again in a few minutes.');
  if (last.status === 404) throw new Error('The Gemini model was not found. Set GEMINI_MODEL to one listed in Google AI Studio.');
  throw new Error(`The model request failed (${last.status || 'network error'}).`);
}

// Google Search runs as its own request. Results are leads only: the agent must still open a page to cite it.
export async function geminiSearch(query, opts) {
  for (const model of SEARCH_MODELS) {
    const r = await post(model, { contents: [{ role: 'user', parts: [{ text: `Find official developer documentation pages for: ${query}` }] }], tools: [{ google_search: {} }] }, opts).catch(() => ({}));
    const c = r.data?.candidates?.[0]; if (!c) continue;
    const results = (c.groundingMetadata?.groundingChunks || []).map(g => g.web).filter(Boolean).slice(0, 8).map(w => ({ title: w.title, url: w.uri }));
    if (results.length) return { results, summary: (c.content?.parts || []).map(p => p.text || '').join('').slice(0, 1500), note: 'Leads only. Open a page with fetch_page before citing it.' };
  }
  return { error: 'Search is unavailable. Go to the provider\'s official developer site with fetch_page and follow its links.' };
}
