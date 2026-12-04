// Ayar sayfası: Kick bölümü
(function () {
  'use strict';
  const $ = (id) => document.getElementById(id);
  const API = () => window.__settings;
  const K = () => API().S.kick;
  const commit = () => API().commit();

  const EVENTS = [
    ['follow', 'Takip'], ['sub', 'Abone'], ['gift', 'Hediye abone'], ['kicks', 'Kicks'], ['host', 'Host / Raid'],
  ];
  const KIND_TR = { follow: 'Takip', sub: 'Abone', gift: 'Hediye abone', kicks: 'Kicks', host: 'Host', command: 'Komut', chat: 'Sohbet', throw: 'Fırlatma', other: 'Diğer olay' };

  // ---------------------------------------------------------- seçenekler (karaktere göre)
  function options() {
    const c = API().caps || {};
    const ex = Object.entries(c.expressions || {}).map(([k, v]) => [k, v.name || k]);
    const ac = Object.entries(c.actions || {}).map(([k, v]) => [k, v.name || k]);
    const layers = c.layers || [];
    const mo = [['jump', 'Zıpla']];
    if (layers.some((l) => l.type === 'brow' || l.type === 'brows')) mo.push(['brow', 'Kaş kaldır']);
    const th = [['*', 'Rastgele']].concat(((API().S.throw || {}).items || []).filter((i) => !i.off).map((i) => [i.id, (i.emoji ? i.emoji + ' ' : '') + i.name]));
    return { ex, ac, mo, th };
  }
  function select(list, value, empty, onChange) {
    const s = document.createElement('select');
    const all = [['', empty]].concat(list);
    if (value && !list.some((x) => x[0] === value)) all.push([value, value + ' (bu karakterde yok)']);
    for (const [v, l] of all) { const o = document.createElement('option'); o.value = v; o.textContent = l; s.append(o); }
    s.value = value || '';
    s.onchange = () => onChange(s.value);
    return s;
  }
  function reactionRow(label, r, onChange, extra, defCount) {
    const o = options();
    r = Object.assign({ expression: '', action: '', motion: '', duration: 3, throw: '', throwCount: 0 }, r || {});
    const row = document.createElement('div'); row.className = 'rrow';
    const lab = label instanceof Node ? label : Object.assign(document.createElement('span'), { className: 'lab', textContent: label });
    const upd = (k) => (v) => { r[k] = v; onChange(r); };
    const dur = document.createElement('input'); dur.type = 'number'; dur.min = 1; dur.max = 30; dur.step = 0.5; dur.value = r.duration; dur.title = 'Mimik süresi (sn)';
    dur.onchange = () => { r.duration = Math.max(1, +dur.value || 3); onChange(r); };
    const cnt = document.createElement('input'); cnt.type = 'number'; cnt.min = 1; cnt.max = 40; cnt.value = r.throwCount || defCount; cnt.title = 'Kaç nesne fırlatılsın';
    cnt.disabled = !r.throw;
    cnt.onchange = () => { r.throwCount = Math.max(1, Math.min(40, +cnt.value || defCount)); cnt.value = r.throwCount; onChange(r); };
    const thSel = select(o.th, r.throw, '— yok', (v) => { r.throw = v; cnt.disabled = !v; if (v && !r.throwCount) r.throwCount = defCount; onChange(r); });
    dur.setAttribute('aria-label', 'Mimik süresi'); cnt.setAttribute('aria-label', 'Fırlatma adedi');
    row.append(lab, select(o.ex, r.expression, '— yok', upd('expression')), select(o.ac, r.action, '— yok', upd('action')),
      select(o.mo, r.motion, '— yok', upd('motion')), thSel, cnt, dur, extra);
    return row;
  }
  function head() {
    const h = document.createElement('div'); h.className = 'rrow rhead';
    ['', 'Mimik', 'Aksiyon', 'Hareket', 'Fırlatma', 'Adet', 'Süre (sn)', ''].forEach((t) => h.append(Object.assign(document.createElement('span'), { textContent: t })));
    return h;
  }
  const btn = (text, fn, cls) => { const b = document.createElement('button'); b.className = cls || 'ghost'; b.textContent = text; b.onclick = fn; return b; };
  const post = (u, body) => fetch(u, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });

  // ---------------------------------------------------------- tablolar
  let tableKey = '';
  function renderTables(force) {
    const k = K();
    const key = JSON.stringify([k.events, k.commands, (API().caps || {}).expressions, (API().caps || {}).actions, (API().S.throw || {}).items]);
    if (!force && key === tableKey) return;
    tableKey = key;
    const ev = $('kEvents'); ev.innerHTML = ''; ev.append(head());
    for (const [id, name] of EVENTS) {
      ev.append(reactionRow(name, k.events[id], (r) => { K().events = Object.assign({}, K().events, { [id]: r }); tableKey = ''; commit(); },
        btn('Dene', () => post('/api/kick/test', { kind: id })), 12));
    }
    const cm = $('kCmds'); cm.innerHTML = '';
    if (!k.commands.length) cm.append(Object.assign(document.createElement('p'), { className: 'note', textContent: 'Henüz komut yok. “Komut ekle” ile bir tane oluştur, ör. !zipla.' }));
    else cm.append(head());
    k.commands.forEach((c, i) => {
      const inp = document.createElement('input'); inp.type = 'text'; inp.value = c.cmd; inp.placeholder = '!komut';
      inp.onchange = () => { let v = inp.value.trim().toLowerCase().split(/\s+/)[0] || ''; if (v && v[0] !== '!') v = '!' + v; K().commands[i].cmd = v; inp.value = v; commit(); };
      const extra = document.createElement('span'); extra.className = 'row gap';
      extra.append(btn('Dene', () => post('/api/kick/test', { chat: K().commands[i].cmd, user: 'deneme' + Math.floor(Math.random() * 1000) })),
        btn('Sil', () => { K().commands.splice(i, 1); tableKey = ''; commit(); renderTables(true); }));
      cm.append(reactionRow(inp, c.reaction, (r) => { K().commands[i].reaction = r; commit(); }, extra, 1));
    });
  }
  $('kAddCmd').onclick = () => {
    K().commands = K().commands.concat([{ cmd: '!yeni', reaction: { expression: '', action: '', motion: 'jump', duration: 3 } }]);
    tableKey = ''; commit(); renderTables(true);
  };

  // ---------------------------------------------------------- alanlar
  function bindInput(id, get, setv) {
    const el = $(id);
    el.addEventListener('change', () => { setv(el.value); commit(); });
    return () => { if (document.activeElement !== el) el.value = get(); };
  }
  const fields = [
    bindInput('kChannel', () => K().channel, (v) => { K().channel = v.trim(); }),
    bindInput('kBot', () => K().botName, (v) => { K().botName = v.trim() || 'BotRix'; }),
    bindInput('kPattern', () => K().followPattern, (v) => { K().followPattern = v.trim() || 'follow|takip'; }),
    bindInput('kCdG', () => K().cooldownGlobal, (v) => { K().cooldownGlobal = Math.max(0, +v || 0); }),
    bindInput('kCdU', () => K().cooldownUser, (v) => { K().cooldownUser = Math.max(0, +v || 0); }),
  ];
  $('kMerge').addEventListener('input', () => { K().mergeWindow = +$('kMerge').value; commit(); });
  $('kEnabled').addEventListener('change', () => { K().enabled = $('kEnabled').checked; commit(); });

  function renderAll() {
    fields.forEach((f) => f());
    $('kEnabled').checked = !!K().enabled;
    if (document.activeElement !== $('kMerge')) $('kMerge').value = K().mergeWindow;
    $('oMerge').textContent = K().mergeWindow + ' sn';
    $('kIds').textContent = K().chatroomId ? 'Sohbet odası: ' + K().chatroomId + (K().channelId ? ' · Kanal: ' + K().channelId : '') : '';
    renderTables(false);
  }

  // ---------------------------------------------------------- kanal bulma
  function setIds(r) {
    K().chatroomId = r.chatroomId; K().channelId = r.channelId; K().enabled = true;
    $('kManual').hidden = true; commit();
  }
  $('kFind').onclick = async () => {
    const ch = $('kChannel').value.trim();
    if (!ch) { $('kChannel').focus(); return; }
    K().channel = ch;
    $('kFind').textContent = 'Aranıyor…';
    try {
      const r = await (await post('/api/kick/lookup', { channel: ch })).json();
      if (r.error) {
        const url = 'https://kick.com/api/v2/channels/' + encodeURIComponent(ch.toLowerCase());
        $('kApiLink').href = url; $('kApiLink').textContent = url;
        $('kManual').hidden = false;
        status('Otomatik bulunamadı: ' + r.error, 'warn');
        commit();
      } else setIds(r);
    } finally { $('kFind').textContent = 'Bağlan'; }
  };
  $('kParse').onclick = async () => {
    const raw = $('kRaw').value;
    let r;
    try { r = await (await post('/api/kick/lookup', { raw })).json(); } catch (e) { r = { error: String(e) }; }
    if (r.error) status('Yapıştırılan yazıda numara bulunamadı: ' + r.error, 'bad');
    else { $('kRaw').value = ''; setIds(r); }
  };

  // ---------------------------------------------------------- durum ve olay listesi
  function status(text, cls) {
    const el = $('kStatus'); el.textContent = text; el.className = 'kstatus ' + (cls || '');
    const p = $('pillKick');
    p.textContent = cls === 'ok' ? 'Kick bağlı' : cls === 'warn' ? 'Kick bağlanıyor' : cls === 'bad' ? 'Kick hatası' : 'Kick kapalı';
    p.className = 'pill ' + (cls || ''); p.title = text;
  }
  const STATE = { off: ['Kapalı. Kanal adını yazıp Bağlan\'a bas.', ''], connecting: ['Bağlanıyor…', 'warn'], connected: ['Bağlı, sohbet dinleniyor.', 'ok'], error: ['', 'bad'] };
  let log = [];
  function renderLog() {
    const box = $('kLog');
    if (!log.length) { box.innerHTML = '<p class="empty">Henüz olay yok. Kanalına bağlanınca burada akmaya başlar.</p>'; return; }
    box.innerHTML = '';
    for (const e of log.slice().reverse()) {
      const it = document.createElement('div');
      it.className = 'it' + (e.result && e.result.startsWith('tepki') ? ' hit' : '');
      const t = new Date(e.t).toLocaleTimeString('tr-TR', { hour: '2-digit', minute: '2-digit', second: '2-digit' });
      const b = document.createElement('b'); b.textContent = (KIND_TR[e.kind] || e.kind) + (e.user ? ' · ' + e.user : '');
      const sp = document.createElement('span'); sp.textContent = ' ' + [e.text, e.count > 1 ? '×' + e.count : ''].filter(Boolean).join(' ');
      const sm = document.createElement('small'); sm.textContent = t + (e.result ? ' — ' + e.result : '');
      it.append(b, sp, sm); box.append(it);
    }
  }
  // ---------------------------------------------------------- bozulma uyarısı (her sekmede üstte)
  const CAUSE = {
    key: ['Kick sohbet altyapısını değiştirmiş görünüyor', 'Kick bağlantı anahtarını reddetti. Uygulama yenisini almayı deniyor; düzelmezse bir güncelleme gerekir.'],
    channel: ['Kick sohbet odasına girilemiyor', 'Kanal numarası yanlış ya da değişmiş olabilir. Yayın Panelinde kanal adını yazıp Bağlan\'a yeniden bas.'],
    network: ['Kick\'e ulaşılamıyor', 'İnternet bağlantını kontrol et. Bağlantı gelince uygulama kendisi yeniden bağlanır.'],
    blocked: ['Kick bağlantıyı reddediyor', 'Kick bu bağlantıya geçici olarak izin vermiyor olabilir. Uygulama denemeye devam ediyor.'],
    unknown: ['Kick bağlantısı koptu', 'Uygulama yeniden bağlanmayı deniyor.'],
  };
  let kickHiddenFor = '', lastKick = null, updAvailable = false;
  function renderKickBanner() {
    const m = lastKick, b = $('kickBanner');
    const show = m && m.state === 'error' && K().enabled && (m.fails >= 2 || m.cause === 'key' || m.cause === 'channel');
    const key = m ? m.cause + '|' + (m.since || '') : '';
    if (!show || kickHiddenFor === key) { b.hidden = true; return; }
    const [t, x] = CAUSE[m.cause] || CAUSE.unknown;
    const mins = m.since ? Math.round((Date.now() - m.since) / 60000) : 0;
    $('kbTitle').textContent = t + (mins >= 1 ? ' (' + mins + ' dakikadır)' : '');
    $('kbText').textContent = x + ' Karakter ve mikrofon çalışmaya devam ediyor; sadece Kick tepkileri duruyor.' +
      (updAvailable && m.cause === 'key' ? ' Aşağıdaki yeni sürüm büyük ihtimalle bu sorunu düzeltiyor.' : '');
    b.hidden = false;
  }
  $('kbHide').onclick = () => { kickHiddenFor = lastKick ? lastKick.cause + '|' + (lastKick.since || '') : ''; renderKickBanner(); };
  $('kbGo').onclick = () => window.__showTab && window.__showTab('yayin');
  window.addEventListener('chibi-update', (ev) => { updAvailable = ev.detail.state === 'available'; renderKickBanner(); });
  setInterval(renderKickBanner, 30000);

  window.addEventListener('chibi-kick', (ev) => {
    const m = ev.detail;
    if (m.type === 'kick') { lastKick = m; renderKickBanner(); }
    if (m.type === 'kick') {
      const [txt, cls] = STATE[m.state] || ['', ''];
      status(m.state === 'error' ? m.error : txt, cls);
      log = m.recent || [];
      renderLog();
    } else if (m.type === 'kickEvent') {
      log.push(m.event); if (log.length > 40) log.shift();
      renderLog();
    }
  });
  window.addEventListener('chibi-settings', () => { if (API()) renderAll(); });
  window.addEventListener('chibi-caps', () => renderTables(true));
})();
