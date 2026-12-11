(() => {
  'use strict';

  const LABEL = 'Grade';
  const PLACEHOLDER = 'Auswählen...';
  const page = window.wrappedJSObject || window;
  const refreshers = new Set();
  let cached = [];

  browser.storage.local.get('gradeOptions').then((s) => { cached = s.gradeOptions || []; }).catch(() => { });

  // In: list of grade texts. Remembers a full list so the detail page has buttons even before Kendo loaded its data.
  function remember(options) {
    if (options.length < 2 || options.join('\n') === cached.join('\n')) return;
    cached = options;
    browser.storage.local.set({ gradeOptions: options }).catch(() => { });
  }

  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

  // In: element id. Out: the page's jQuery object for it, or null when weclapp's jQuery isn't there.
  function $page(id) {
    return page.$j ? page.$j('#' + CSS.escape(id)) : null;
  }

  // In: a .forms-row. Out: true when its label reads "Grade" (ignoring the required star).
  function isGradeRow(row) {
    const label = row.querySelector(':scope > .forms-label');
    return !!label && label.textContent.replace('*', '').trim() === LABEL;
  }

  // In: the popup's hidden <select>. Out: field adapter that reads options and sets the value like a user pick would.
  function selectField(select) {
    const box = select.closest('.k-dropdown') || select;
    const placeholder = box.getAttribute('data-kph-no-selection-label') || PLACEHOLDER;
    const real = (o) => o.text.trim() && o.text.trim() !== placeholder;
    return {
      key: select,
      widget: box,
      options: async () => [...select.options].filter(real).map((o) => o.text.trim()),
      current: () => { const o = select.selectedOptions[0]; return o && real(o) ? o.text.trim() : ''; },
      set(text) {
        const opt = [...select.options].find((o) => o.text.trim() === text);
        if (!opt) return;
        const kendo = $page(select.id)?.data('kendoDropDownList');
        if (kendo) { kendo.value(opt.value); kendo.trigger('change'); }
        select.value = opt.value;
        select.dispatchEvent(new Event('change', { bubbles: true }));
        const shown = box.querySelector('.k-input');
        if (shown) { shown.textContent = text; shown.classList.remove('placeholder'); }
      },
    };
  }

  // In: the detail page's hidden combobox input (id ends in _I). Out: field adapter backed by the Kendo ComboBox.
  function comboField(hidden) {
    const widget = () => $page(hidden.id)?.data('kendoComboBox');
    const textOf = (w, item) => {
      const f = w.options.dataTextField;
      return String(typeof item === 'object' && f ? item[f] : item).trim();
    };
    const items = (w) => {
      const view = w.dataSource.view();
      const out = [];
      for (let i = 0; i < view.length; i++) out.push(textOf(w, view[i]));
      return out.filter(Boolean);
    };
    return {
      key: hidden,
      widget: hidden.closest('.k-combobox') || hidden,
      async options() {
        const w = widget();
        if (!w) return cached;
        let list = items(w);
        if (list.length < 2) {
          try { w.dataSource.read(); } catch (e) { }
          for (let i = 0; i < 30 && list.length < 2; i++) { await sleep(100); list = items(w); }
        }
        return list.length >= cached.length ? list : cached;
      },
      current: () => (document.getElementById(hidden.id + '_input') || hidden).value.trim(),
      set(text) {
        const w = widget();
        if (!w) return;
        const idx = items(w).indexOf(text);
        if (idx >= 0) w.select(idx); else w.value(text);
        if (typeof w._change === 'function') w._change();
        else { w.trigger('change'); $page(hidden.id).trigger('change'); }
      },
    };
  }

  // In: a Grade row. Out: matching adapter, or null if the row holds neither widget.
  function fieldFor(row) {
    const select = row.querySelector('.forms-input select');
    if (select) return selectField(select);
    const hidden = row.querySelector('.forms-input .k-combobox input[id$="_I"]');
    return hidden ? comboField(hidden) : null;
  }

  // In: a Grade row. Replaces weclapp's dropdown with one button per grade, built from whatever options the field has.
  async function enhance(row) {
    const field = fieldFor(row);
    if (!field || field.key.dataset.gradeButtons) return;
    field.key.dataset.gradeButtons = '1';

    const options = await field.options();
    if (!options.length || !field.key.isConnected) { delete field.key.dataset.gradeButtons; return; }
    if (field.key.tagName === 'SELECT') remember(options);

    row.querySelectorAll('.mk-grade').forEach((g) => g.remove());
    const group = document.createElement('div');
    group.className = 'mk-grade';
    for (const text of options) {
      const b = document.createElement('button');
      b.type = 'button';
      b.textContent = text;
      b.addEventListener('click', () => { field.set(text); refresh(); });
      group.appendChild(b);
    }
    const refresh = () => {
      if (!group.isConnected) { refreshers.delete(refresh); return; }
      const cur = field.current();
      for (const b of group.children) b.classList.toggle('active', b.textContent === cur);
    };
    refreshers.add(refresh);
    field.widget.before(group);
    field.widget.style.display = 'none';
    refresh();
  }

  // Scans the page for Grade rows that don't have buttons yet and re-syncs the highlighted button on existing ones.
  function scan() {
    document.querySelectorAll('.forms-row').forEach((row) => { if (isGradeRow(row)) enhance(row); });
    refreshers.forEach((r) => r());
  }

  const style = document.createElement('style');
  style.textContent = `
    .mk-grade { display:inline-flex; flex-wrap:wrap; gap:4px; vertical-align:middle; }
    .mk-grade button { min-width:36px; padding:4px 10px; border:1px solid #c5ccd6; border-radius:4px;
      background:#fff; color:#1d2433; font:600 13px/1.2 system-ui,-apple-system,"Segoe UI",sans-serif; cursor:pointer; }
    .mk-grade button:hover { border-color:#4a7fd6; background:#f0f5ff; }
    .mk-grade button.active { background:#2f6fd6; border-color:#2f6fd6; color:#fff; }`;
  (document.head || document.documentElement).appendChild(style);

  let queued = false;
  new MutationObserver(() => {
    if (queued) return;
    queued = true;
    requestAnimationFrame(() => { queued = false; scan(); });
  }).observe(document.documentElement, { childList: true, subtree: true });
  scan();
})();
