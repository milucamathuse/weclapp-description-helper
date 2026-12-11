'use strict';
// All server traffic goes through here: weclapp is https and the server is plain http,
// so a content-script fetch would be blocked as mixed content. The extension origin is not.

const SERVER = TB_SERVER;
const MAX_AGE_MS = 5 * 60 * 1000;

let inflight = null;

function toPhrasesTxt(categories) {
  const out = [];
  for (const c of categories) {
    out.push(`[${c.name}]`);
    for (const p of c.phrases) out.push(p.text);
    out.push('');
  }
  return out.join('\n');
}

async function api(method, path, body) {
  const res = await fetch(SERVER + path, {
    method,
    headers: body ? { 'Content-Type': 'application/json' } : {},
    body: body ? JSON.stringify(body) : undefined,
    cache: 'no-store',
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `Server antwortet mit ${res.status}`);
  return data;
}

// Fetches the team list and caches it. Content scripts pick it up via storage.onChanged.
function refresh(force) {
  if (inflight) return inflight;
  inflight = (async () => {
    const { teamFetchedAt = 0 } = await browser.storage.local.get('teamFetchedAt');
    if (!force && Date.now() - teamFetchedAt < MAX_AGE_MS) return { ok: true, cached: true };
    try {
      const categories = await api('GET', '/api/categories');
      await browser.storage.local.set({
        teamPhrases: toPhrasesTxt(categories),
        teamCategories: categories.map((c) => ({ id: c.id, name: c.name, count: c.phrases.length })),
        teamFetchedAt: Date.now(),
        teamError: '',
      });
      return { ok: true };
    } catch (e) {
      await browser.storage.local.set({ teamError: e.message || 'Server nicht erreichbar' });
      return { ok: false, error: e.message };
    }
  })().finally(() => { inflight = null; });
  return inflight;
}

async function addPhrase({ categoryId, newCategory, text }) {
  let id = categoryId;
  if (!id) {
    try {
      id = (await api('POST', '/api/categories', { name: newCategory })).id;
    } catch (e) {
      // Someone else created it meanwhile: use theirs.
      await refresh(true);
      const { teamCategories = [] } = await browser.storage.local.get('teamCategories');
      const hit = teamCategories.find((c) => c.name.toLowerCase() === String(newCategory).trim().toLowerCase());
      if (!hit) throw e;
      id = hit.id;
    }
  }
  const phrase = await api('POST', '/api/phrases', { category_id: id, text });
  await refresh(true);
  return { ok: true, phrase, categoryId: id };
}

browser.runtime.onMessage.addListener((msg) => {
  if (msg?.type === 'refresh') return refresh(!!msg.force);
  if (msg?.type === 'addPhrase') return addPhrase(msg).catch((e) => ({ ok: false, error: e.message }));
  return undefined;
});

browser.runtime.onStartup.addListener(() => refresh(true));
browser.runtime.onInstalled.addListener(() => refresh(true));
