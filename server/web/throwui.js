// Yayın Paneli: fırlatma nesneleri ve ayarları
(function () {
  'use strict';
  const $ = (id) => document.getElementById(id);
  const API = () => window.__settings;
  const T = () => API().S.throw;
  const commit = () => API().commit();
  const toast = (t, b) => window.__toast && window.__toast(t, b);
  const TR = { 'ı': 'i', 'İ': 'i', 'ğ': 'g', 'Ğ': 'g', 'ü': 'u', 'Ü': 'u', 'ş': 's', 'Ş': 's', 'ö': 'o', 'Ö': 'o', 'ç': 'c', 'Ç': 'c' };
  const slug = (s) => String(s).replace(/[ıİğĞüÜşŞöÖçÇ]/g, (c) => TR[c]).toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 24) || 'nesne';
  const uniq = (base) => { const ids = new Set(T().items.map((i) => i.id)); let id = slug(base), n = 2; while (ids.has(id)) id = slug(base) + '_' + n++; return id; };
  const setItems = (list) => { T().items = list; commit(); render(true); };
  const patch = (id, p) => { T().items = T().items.map((i) => (i.id === id ? Object.assign({}, i, p) : i)); commit(); };
  const fire = (id, count) => fetch('/api/trigger', { method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ kind: 'throw', id, opts: { count } }) }).catch(() => {});

  // ---------------------------------------------------------- ayarlar
  function normCmd(v) { v = String(v || '').trim().toLocaleLowerCase('tr').split(/\s+/)[0] || ''; if (v && v[0] !== '!') v = '!' + v; return v || '!fırlat'; }
  $('thEnabled').addEventListener('change', () => { T().enabled = $('thEnabled').checked; commit(); });
  $('thCmd').addEventListener('change', () => { T().cmd = normCmd($('thCmd').value); commit(); });
  $('thCdG').addEventListener('change', () => { T().cooldownGlobal = Math.max(0, +$('thCdG').value || 0); commit(); });
  $('thCdU').addEventListener('change', () => { T().cooldownUser = Math.max(0, +$('thCdU').value || 0); commit(); });
  $('thSize').addEventListener('input', () => { T().size = +$('thSize').value; commit(); });
  $('thShake').addEventListener('change', () => { T().shake = $('thShake').checked; commit(); });
  $('thRain').onclick = () => fire('*', 12);

  function renderFields() {
    const t = T();
    $('thEnabled').checked = !!t.enabled;
    $('thShake').checked = t.shake !== false;
    for (const [id, v] of [['thCmd', t.cmd], ['thCdG', t.cooldownGlobal], ['thCdU', t.cooldownUser], ['thSize', t.size]]) if (document.activeElement !== $(id)) $(id).value = v;
    $('oThSize').textContent = Math.round(t.size * 100) + '%';
    const first = (t.items || []).find((i) => !i.off);
    $('thCmdShow').textContent = t.cmd + ' ' + (first ? first.name.toLocaleLowerCase('tr') : 'domates');
    $('throwCard').classList.toggle('dim', !t.enabled);
  }

  // ---------------------------------------------------------- nesneler
  let key = '';
  function render(force) {
    const caps = API().caps || {};
    const ex = Object.entries(caps.expressions || {});
    const k = JSON.stringify([T().items, ex.map((e) => e[0]), API().S.hotkeys]);
    if (!force && k === key) return; key = k;
    const box = $('thItems'); box.innerHTML = '';
    if (!T().items.length) box.innerHTML = '<p class="note">Hiç nesne yok. Aşağıdan emoji ya da kendi görselinle ekle.</p>';
    for (const it of T().items) {
      const card = document.createElement('div'); card.className = 'th' + (it.off ? ' off' : '');
      let pic;
      if (it.image) {
        pic = document.createElement('button'); pic.type = 'button'; pic.className = 'pic'; pic.title = 'Fırlat';
        const im = document.createElement('img'); im.src = '/throws/' + encodeURIComponent(it.image); im.alt = it.name; pic.append(im);
        pic.onclick = () => fire(it.id, 1);
      } else {
        // emoji kutusu: tıklayıp başka emoji yazılabilir
        pic = document.createElement('input'); pic.className = 'pic'; pic.value = it.emoji || '❤️'; pic.maxLength = 8;
        pic.title = 'Emojiyi değiştirmek için tıkla ve yeni emoji yaz (Windows: Win + .)'; pic.setAttribute('aria-label', it.name + ' emojisi');
        pic.onchange = () => { const v = pic.value.trim(); if (v) { patch(it.id, { emoji: v }); render(true); } else pic.value = it.emoji; };
      }
      const name = document.createElement('input'); name.className = 'txt'; name.value = it.name; name.maxLength = 24; name.setAttribute('aria-label', 'Nesnenin adı');
      name.onchange = () => { const v = name.value.trim() || it.name; name.value = v; patch(it.id, { name: v }); renderFields(); };
      const line = document.createElement('div'); line.className = 'line';
      const sel = document.createElement('select'); sel.setAttribute('aria-label', 'Çarpınca hangi mimik');
      const opts = [['', 'Mimik yapmasın']].concat(ex.map(([k2, v]) => [k2, (v.name || k2)]));
      if (it.expr && !ex.some((e) => e[0] === it.expr)) opts.push([it.expr, it.expr + ' (bu karakterde yok)']);
      for (const [v, l] of opts) { const o = document.createElement('option'); o.value = v; o.textContent = l; sel.append(o); }
      sel.value = it.expr || '';
      sel.onchange = () => patch(it.id, { expr: sel.value });
      line.append(Object.assign(document.createElement('small'), { textContent: 'Çarpınca', style: 'color:var(--muted);font-weight:700;font-size:12px' }), sel);
      const acts = document.createElement('div'); acts.className = 'acts';
      const sw = document.createElement('label'); sw.className = 'sw small';
      const cb = document.createElement('input'); cb.type = 'checkbox'; cb.checked = !it.off;
      cb.onchange = () => { patch(it.id, { off: !cb.checked }); render(true); renderFields(); };
      sw.append(cb, document.createElement('i'), document.createTextNode('Kullanılsın'));
      const hk = (API().S.hotkeys || []).find((h) => h.kind === 'throw' && h.id === it.id);
      const kb = document.createElement('button'); kb.className = 'link'; kb.textContent = hk ? hk.keys : 'Kısayol';
      kb.title = 'Bu nesneyi fırlatan kısayol ata';
      kb.onclick = () => API().captureHotkey({ kind: 'throw', id: it.id, label: 'Fırlat: ' + it.name });
      const del = document.createElement('button'); del.className = 'link del'; del.textContent = 'Sil';
      del.onclick = () => {
        if (!confirm('"' + it.name + '" listeden silinsin mi?')) return;
        if (it.image) fetch('/api/throws/' + encodeURIComponent(it.image), { method: 'DELETE' }).catch(() => {});
        setItems(T().items.filter((x) => x.id !== it.id));
      };
      const tr = document.createElement('button'); tr.className = 'link'; tr.textContent = 'Dene'; tr.onclick = () => fire(it.id, 1);
      acts.append(sw, tr, kb, del);
      card.append(pic, name, line, acts);
      box.append(card);
    }
  }

  // Yeni emoji nesnesi: listeye eklenir, adı ve emojisi yerinde düzenlenir
  $('thAddEmoji').onclick = () => {
    const id = uniq('balon');
    setItems(T().items.concat([{ id, name: 'Balon', emoji: '🎈', image: '', expr: '' }]));
    const card = $('thItems').lastElementChild;
    if (card) { card.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); const n = card.querySelector('.txt'); if (n) { n.focus(); n.select(); } }
    toast('Balon eklendi. Adını ve emojisini değiştirebilirsin.');
  };
  $('thAddImage').onclick = () => $('thFile').click();
  $('thFile').onchange = async () => {
    const f = $('thFile').files[0]; $('thFile').value = '';
    if (!f) return;
    if (f.size > 4 * 1024 * 1024) { toast('Görsel 4 MB\'tan küçük olmalı', true); return; }
    const guess = f.name.replace(/\.[a-z0-9]+$/i, '').replace(/[_-]+/g, ' ').trim().slice(0, 24) || 'Nesne';
    const name = guess.charAt(0).toLocaleUpperCase('tr') + guess.slice(1);
    try {
      const r = await fetch('/api/throws?name=' + encodeURIComponent(name) + '&file=' + encodeURIComponent(f.name), { method: 'POST', body: f });
      if (!r.ok) throw new Error(await r.text());
      const j = await r.json();
      setItems(T().items.concat([{ id: uniq(name), name, emoji: '', image: j.file, expr: '' }]));
      const card = $('thItems').lastElementChild;
      if (card) { const n = card.querySelector('.txt'); if (n) { n.focus(); n.select(); } }
      toast(name + ' eklendi. İzleyicilerin yazacağı adı değiştirebilirsin.');
    } catch (e) { toast('Görsel eklenemedi: ' + e.message, true); }
  };

  window.addEventListener('chibi-settings', () => { if (API()) { renderFields(); render(false); } });
  window.addEventListener('chibi-caps', () => render(true));
  window.addEventListener('chibi-hotkeys', () => render(true));
})();
