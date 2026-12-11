(async () => {
  'use strict';

  const M = window.WeclappPhraseMatcher;
  const NEW = '__new__';
  const $ = (id) => document.getElementById(id);
  const form = $('form');
  const select = $('category');
  const newWrap = $('new-wrap');
  const newInput = $('new-category');
  const textEl = $('text');
  const submit = $('submit');
  const msg = $('msg');

  $('open').href = TB_SERVER + '/';

  let categories = [];
  let existing = new Map(); // normalized text -> category name
  let busy = false;

  const clean = (s) => s.replace(/\s+/g, ' ').replace(/[;,\s]+$/, '').trim();

  function say(text, kind) {
    msg.textContent = text || '';
    msg.className = 'msg' + (kind ? ` msg--${kind}` : '');
  }

  async function readCache() {
    const s = await browser.storage.local.get(['teamCategories', 'teamPhrases', 'teamFetchedAt', 'teamError', 'lastCategoryId']);
    categories = s.teamCategories || [];
    existing = new Map(M.parsePhrases(s.teamPhrases || '').map((p) => [p.norm, p.category]));
    renderCategories(s.lastCategoryId);
    renderSync(s);
  }

  function renderCategories(preferId) {
    const current = select.value && select.value !== NEW ? Number(select.value) : preferId;
    const keepNew = select.value === NEW;
    select.textContent = '';
    for (const c of categories) select.add(new Option(c.name, c.id));
    select.add(new Option('Neue Kategorie …', NEW));
    if (keepNew || !categories.length) select.value = NEW;
    else if (categories.some((c) => c.id === current)) select.value = String(current);
    else select.value = String(categories[0].id);
    newWrap.hidden = select.value !== NEW;
  }

  function renderSync({ teamFetchedAt, teamError }) {
    const sync = $('sync');
    sync.className = '';
    const n = existing.size;
    if (teamError) {
      sync.className = 'warn';
      sync.textContent = teamFetchedAt ? 'Server nicht erreichbar, du siehst die letzte Liste' : 'Server nicht erreichbar';
    } else if (teamFetchedAt) {
      const t = new Date(teamFetchedAt).toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' });
      sync.textContent = `${n} Textbausteine · Stand ${t}`;
    } else {
      sync.textContent = 'Lade Liste …';
    }
  }

  function validate() {
    const text = clean(textEl.value);
    const isNew = select.value === NEW;
    let ok = !!text && (!isNew || !!clean(newInput.value));
    const dup = text && existing.get(M.normalize(text));
    if (dup) {
      say(`Den gibt es schon in „${dup}“.`, 'warn');
      ok = false;
    } else if (msg.classList.contains('msg--warn')) {
      say('');
    }
    submit.disabled = !ok || busy;
    return ok;
  }

  select.addEventListener('change', () => {
    newWrap.hidden = select.value !== NEW;
    if (!newWrap.hidden) newInput.focus();
    else browser.storage.local.set({ lastCategoryId: Number(select.value) });
    validate();
  });
  newInput.addEventListener('input', validate);
  textEl.addEventListener('input', () => { if (msg.classList.contains('msg--ok')) say(''); validate(); });
  textEl.addEventListener('keydown', (e) => {
    // Phrases are single lines: Enter adds, it never inserts a line break.
    if (e.key === 'Enter') { e.preventDefault(); form.requestSubmit(); }
  });

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (busy || !validate()) return;

    const text = clean(textEl.value);
    let categoryId = select.value === NEW ? null : Number(select.value);
    let newCategory = null;
    if (!categoryId) {
      newCategory = clean(newInput.value);
      const same = categories.find((c) => c.name.toLowerCase() === newCategory.toLowerCase());
      if (same) { categoryId = same.id; newCategory = null; }
    }

    busy = true;
    submit.disabled = true;
    say('Speichere …');
    const res = await browser.runtime.sendMessage({ type: 'addPhrase', categoryId, newCategory, text })
      .catch((err) => ({ ok: false, error: err.message }));
    busy = false;

    if (!res || !res.ok) {
      say(res?.error ? `Hat nicht geklappt: ${res.error}` : 'Hat nicht geklappt.', 'error');
      validate();
      return;
    }

    await browser.storage.local.set({ lastCategoryId: res.categoryId });
    select.value = String(res.categoryId); // may not exist yet; readCache re-selects it
    newInput.value = '';
    textEl.value = '';
    await readCache();
    select.value = String(res.categoryId);
    newWrap.hidden = true;
    const name = categories.find((c) => c.id === res.categoryId)?.name || '';
    say(`Hinzugefügt in „${name}“.`, 'ok');
    validate();
    textEl.focus();
  });

  browser.storage.onChanged.addListener((changes) => {
    if (changes.teamCategories || changes.teamError || changes.teamFetchedAt) readCache().then(validate);
  });

  await readCache();
  validate();
  textEl.focus();
  browser.runtime.sendMessage({ type: 'refresh', force: true }).catch(() => { });
})();
