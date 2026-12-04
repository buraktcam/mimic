(function () {
  'use strict';
  const { DEFAULTS, merge, clamp } = window.Chibi;
  const $ = (id) => document.getElementById(id);

  // Varsayılanlardaki dizilerle aynı nesneyi paylaşmamak için derin kopya
  const mergeS = (o) => JSON.parse(JSON.stringify(merge(DEFAULTS, o || {})));
  let S = mergeS({});
  let lastSent = '';
  let overlays = 0;
  let obsDevices = [], obsCurrent = null, obsStatus = null;
  let chars = [];
  let previewOn = true;
  try { previewOn = localStorage.getItem('chibi.preview') !== '0'; } catch (e) {}

  // ------------------------------------------------------------ kaydetme
  let saveTimer = null, lastEdit = 0;
  function save() {
    lastEdit = performance.now();
    $('pillSave').textContent = 'Kaydediliyor…'; $('pillSave').classList.remove('idle');
    clearTimeout(saveTimer);
    saveTimer = setTimeout(async () => {
      const body = JSON.stringify(S);
      lastSent = body;
      try {
        const r = await fetch('/api/settings', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body });
        $('pillSave').textContent = r.ok ? 'Kaydedildi' : 'Kaydedilemedi';
        if (r.ok) setTimeout(() => { if ($('pillSave').textContent === 'Kaydedildi') $('pillSave').classList.add('idle'); }, 1500);
      } catch (e) { $('pillSave').textContent = 'Sunucuya ulaşılamadı'; }
    }, 180);
  }
  function set(path, value) {
    const keys = path.split('.'); let o = S;
    for (let i = 0; i < keys.length - 1; i++) o = o[keys[i]];
    o[keys[keys.length - 1]] = value;
    renderUI(); save(); updateLocalMic();
  }

  // ------------------------------------------------------------ karakterler
  async function loadChars() {
    try { chars = await (await fetch('/api/characters', { cache: 'no-store' })).json(); } catch (e) { chars = []; }
    // seçili karakter yoksa (ilk kurulum ya da silindi) ilk karakteri seç
    const ok = chars.filter((c) => !c.error);
    if (ok.length && !ok.some((c) => c.id === S.character)) { set('character', ok[0].id); }
    renderChars();
  }
  function renderChars() {
    const box = $('chars'); box.innerHTML = '';
    for (const c of chars) {
      const el = document.createElement('div');
      el.className = 'char' + (c.id === S.character ? ' sel' : '') + (c.error ? ' err' : '');
      const img = document.createElement('img');
      img.alt = ''; img.loading = 'lazy';
      if (c.thumbnail) img.src = '/characters/' + encodeURIComponent(c.id) + '/' + c.thumbnail.split('/').map(encodeURIComponent).join('/');
      const b = document.createElement('b'); b.textContent = c.name;
      const sm = document.createElement('small');
      sm.textContent = c.error ? c.error : (c.format === 'frames' ? 'tam kare karakter' : 'katmanlı karakter');
      const acts = document.createElement('div'); acts.className = 'cacts';
      const share = document.createElement('a'); share.textContent = 'Paylaş'; share.href = '/api/chars/' + encodeURIComponent(c.id) + '/export';
      share.title = 'Karakteri .mimic dosyası olarak indir, arkadaşına gönder'; share.onclick = (e) => e.stopPropagation();
      const del = document.createElement('button'); del.className = 'link del'; del.textContent = 'Sil'; del.title = 'Karakteri kaldır';
      del.onclick = async (e) => {
        e.stopPropagation();
        if (!confirm('"' + c.name + '" silinsin mi?\n\nKarakter klasöründeki .cop klasörüne taşınır, istersen oradan geri alabilirsin.')) return;
        await fetch('/api/chars/' + encodeURIComponent(c.id), { method: 'DELETE' });
        if (S.character === c.id) { const other = chars.find((x) => x.id !== c.id && !x.error); if (other) set('character', other.id); }
        loadChars();
      };
      if (!c.error && c.format !== 'frames') {
        const ed = document.createElement('button'); ed.className = 'link'; ed.textContent = 'Düzenle'; ed.title = 'Parça ekle, değiştir ya da kaldır';
        ed.onclick = (e) => { e.stopPropagation(); window.__wizard && window.__wizard.edit(c.id); };
        acts.append(ed);
      }
      acts.append(share, del);
      el.append(img, b, sm, acts);
      if (!c.error) { el.onclick = () => set('character', c.id); el.tabIndex = 0; el.onkeydown = (e) => { if (e.key === 'Enter') set('character', c.id); }; }
      box.append(el);
    }
    if (!chars.length) {
      const em = document.createElement('div'); em.className = 'emptychars';
      em.innerHTML = '<b>Henüz karakterin yok</b><span>Yandaki kutuya tıklayıp ilk karakterini oluştur. Birinin paylaştığı bir <b>.mimic</b> dosyası varsa sayfaya sürükleyip bırakman da yeterli.</span>';
      box.append(em);
    }
    $('previewBox').classList.toggle('nochar', !chars.some((c) => !c.error));
    const nt = document.createElement('button'); nt.className = 'newtile'; nt.type = 'button';
    nt.innerHTML = '<b>+</b>Yeni karakter oluştur';
    nt.onclick = () => window.__wizard && window.__wizard.open();
    box.append(nt);
  }

  // ------------------------------------------------------------ arayüz
  const fmtDb = (v) => Math.round(v) + ' dB';
  const dbToPct = (db) => clamp((db + 70) / 70, 0, 1) * 100;

  function bindRange(id, path, fmt) {
    const el = $(id);
    el.addEventListener('input', () => set(path, +el.value));
    return () => {
      const v = path.split('.').reduce((o, k) => o[k], S);
      if (document.activeElement !== el) el.value = v;
      const out = $('o' + id.slice(1)); if (out && fmt) out.textContent = fmt(v);
    };
  }
  function bindToggle(id, path) {
    const el = $(id);
    el.addEventListener('change', () => set(path, el.checked));
    return () => {
      el.checked = !!path.split('.').reduce((o, k) => o[k], S);
      document.querySelectorAll('.sub[data-for="' + id + '"]').forEach((s) => s.classList.toggle('off', !el.checked));
    };
  }
  function bindSeg(id, path, conv) {
    const el = $(id);
    el.querySelectorAll('button').forEach((b) => b.addEventListener('click', () => set(path, conv(b.dataset.v))));
    return () => {
      const v = String(path.split('.').reduce((o, k) => o[k], S));
      el.querySelectorAll('button').forEach((b) => b.classList.toggle('on', b.dataset.v === v));
    };
  }
  const pct = (v) => Math.round(v * 100) + '%';
  const updaters = [
    bindRange('rThr', 'thresholdDb', fmtDb),
    bindRange('rFull', 'fullDb', fmtDb),
    bindRange('rBlinkMin', 'blink.min'),
    bindRange('rBlinkMax', 'blink.max'),
    bindRange('rDouble', 'blink.double', pct),
    bindRange('rWink', 'blink.wink', pct),
    bindRange('rExprDur', 'exprDuration', (v) => v + ' sn'),
    bindRange('rSmooth', 'smooth', (v) => (v <= 0.02 ? 'kapalı' : Math.round(v * 100) + '%')),
    bindToggle('tVis', 'visemes.enabled'),
    bindToggle('tHair', 'hair.enabled'),
    bindRange('rHair', 'hair.amount', pct),
    bindToggle('tGaze', 'gaze.enabled'),
    bindRange('rGaze', 'gaze.often', pct),
    bindRange('rEmph', 'browEmphasis.sensitivity', pct),
    bindRange('rBrowS', 'browStrength', pct),
    bindRange('rBreathe', 'breathe.amount', pct),
    bindRange('rBounce', 'bounce.amount', pct),
    bindToggle('tBlink', 'blink.enabled'),
    bindToggle('tEmph', 'browEmphasis.enabled'),
    bindToggle('tBrowRand', 'browRandom.enabled'),
    bindToggle('tBreathe', 'breathe.enabled'),
    bindToggle('tBounce', 'bounce.enabled'),
    bindToggle('tLocked', 'bodyLocked'),
    bindToggle('tMirror', 'mirror'),
    bindToggle('tBrand', 'brand'),
    bindSeg('segAlign', 'align', (v) => v),
    bindSeg('segSource', 'micSource', (v) => v),
    bindSeg('segFps', 'fps', (v) => +v),
    bindToggle('tAuto', 'auto.enabled'),
    bindToggle('tAutoLaugh', 'auto.laugh.enabled'),
    bindToggle('tAutoShout', 'auto.shout.enabled'),
    bindToggle('tAutoSilence', 'auto.silence.enabled'),
    bindRange('rSilence', 'auto.silence.after', (v) => v + ' sn'),
    bindToggle('tIdle', 'idle.enabled'),
    bindToggle('tUpdAuto', 'updates.auto'),
    bindRange('rIdleAfter', 'idle.after', (v) => v + ' sn'),
    bindRange('rIdleMin', 'idle.min'),
    bindRange('rIdleMax', 'idle.max'),
  ];
  $('rIdleMin').addEventListener('input', () => { if (S.idle.max < S.idle.min + 10) set('idle.max', S.idle.min + 10); });
  $('rIdleMax').addEventListener('input', () => { if (S.idle.max < S.idle.min + 10) set('idle.min', Math.max(10, S.idle.max - 10)); });
  for (const [sel, path] of [['sAutoLaugh', 'auto.laugh.expr'], ['sAutoShout', 'auto.shout.expr'], ['sAutoSilence', 'auto.silence.expr']]) {
    $(sel).addEventListener('change', () => set(path, $(sel).value));
  }
  // Eşik/tam seviye birbirini geçmesin
  $('rThr').addEventListener('input', () => { if (S.fullDb < S.thresholdDb + 5) set('fullDb', Math.min(0, S.thresholdDb + 5)); });
  $('rFull').addEventListener('input', () => { if (S.fullDb < S.thresholdDb + 5) set('thresholdDb', S.fullDb - 5); });
  $('rBlinkMin').addEventListener('input', () => { if (S.blink.max < S.blink.min + 0.5) set('blink.max', S.blink.min + 0.5); });
  $('rBlinkMax').addEventListener('input', () => { if (S.blink.max < S.blink.min + 0.5) set('blink.min', Math.max(1, S.blink.max - 0.5)); });

  window.__settings = { get S() { return S; }, get caps() { return caps; }, commit() { renderUI(); save(); }, trigBtn: (l, k, i) => trigBtn(l, k, i), copyText: (t) => copyText(t), doURL: (k, i) => doURL(k, i), captureHotkey: (t) => captureHotkey(t) };
  function renderUI() {
    window.dispatchEvent(new Event('chibi-settings'));
    updaters.forEach((u) => u());
    loadCaps();
    $('oBlink').textContent = S.blink.min + '–' + S.blink.max + ' sn';
    $('oIdleEvery').textContent = S.idle.min + '–' + S.idle.max + ' sn';
    $('sdChar').textContent = origin + '/api/do?kind=character&id=' + S.character;
    renderAutoSelects(); renderIdleActs();
    $('markThr').style.left = dbToPct(S.thresholdDb) + '%';
    $('markFull').style.left = dbToPct(S.fullDb) + '%';
    $('bodyOpts').classList.toggle('off', !!S.bodyLocked);
    document.querySelectorAll('.char').forEach((el, i) => chars[i] && el.classList.toggle('sel', chars[i].id === S.character));
    $('sourceNote').innerHTML = S.micSource === 'tab'
      ? 'Mikrofonu bu pencere dinliyor ve sesi OBS\'teki karaktere iletiyor. <b>Yayın boyunca bu pencereyi kapatma.</b>'
      : 'Mikrofonu doğrudan OBS\'teki tarayıcı kaynağı dinler. Bu pencereyi kapatsan da çalışır.';
    renderDevices(); renderPills();
  }

  // ------------------------------------------------------------ mikrofon listesi
  let localDevices = [];
  function renderDevices() {
    const sel = $('selDevice');
    const tab = S.micSource === 'tab';
    const list = tab ? localDevices : obsDevices;
    const cur = tab ? S.tabDeviceId || '' : S.deviceId || '';
    const opts = [['', 'Varsayılan mikrofon']].concat(list.filter((d) => d.id && d.id !== 'default' && d.id !== 'communications').map((d) => [d.id, d.label || 'Mikrofon']));
    const key = JSON.stringify(opts) + cur;
    if (sel.dataset.key === key) return;
    sel.dataset.key = key;
    sel.innerHTML = '';
    for (const [id, label] of opts) { const o = document.createElement('option'); o.value = id; o.textContent = label; sel.append(o); }
    sel.value = opts.some((o) => o[0] === cur) ? cur : '';
    sel.disabled = !tab && !list.length;
    if (!tab && !list.length) sel.options[0].textContent = overlays ? 'Varsayılan mikrofon' : 'OBS bağlanınca listelenecek';
  }
  $('selDevice').addEventListener('change', () => {
    const sel = $('selDevice'); const label = sel.value ? sel.options[sel.selectedIndex].textContent : '';
    if (S.micSource === 'tab') { S.tabDeviceId = sel.value; S.tabDeviceLabel = label; }
    else { S.deviceId = sel.value; S.deviceLabel = label; }
    renderUI(); save(); restartLocalMic();
  });

  // kurulum kontrol listesi (Ayarlar sekmesinin üstü)
  let kickState = 'off';
  function renderSetup() {
    const micOk = heardVoice || (S.micSource === 'tab' ? localMic.ok && localMic.db > S.thresholdDb : !!(obsStatus && obsStatus.mic === 'ok' && heardVoice));
    const obsOk = overlays > 0, kickOk = !!(S.kick && S.kick.enabled && kickState === 'connected');
    $('ckMic').classList.toggle('done', micOk); $('ckObs').classList.toggle('done', obsOk); $('ckKick').classList.toggle('done', kickOk);
    let hidden = false; try { hidden = localStorage.getItem('mimic.setupHidden') === '1'; } catch (e) {}
    const all = micOk && obsOk && kickOk;
    $('setup').hidden = all || hidden;
    $('setupDot').hidden = micOk && obsOk;
  }
  $('setupHide').onclick = () => { try { localStorage.setItem('mimic.setupHidden', '1'); } catch (e) {} renderSetup(); };
  window.addEventListener('chibi-kick', (ev) => { if (ev.detail.type === 'kick') { kickState = ev.detail.state; renderSetup(); } });

  function renderPills() {
    renderSetup();
    const po = $('pillObs');
    po.textContent = overlays ? 'OBS bağlı' + (overlays > 1 ? ' (' + overlays + ')' : '') : 'OBS bağlı değil';
    po.className = 'pill ' + (overlays ? 'ok' : 'warn');
    const pm = $('pillMic');
    if (S.micSource === 'tab') {
      pm.textContent = 'Mikrofon bu pencerede' + (localMic.ok ? '' : ' (kapalı)');
      pm.className = 'pill ' + (localMic.ok ? 'ok' : 'bad');
    } else if (!overlays || !obsStatus) { pm.textContent = 'Mikrofon'; pm.className = 'pill'; }
    else if (obsStatus.mic === 'ok') { pm.textContent = 'Mikrofon açık'; pm.title = obsStatus.micMessage || ''; pm.className = 'pill ok'; }
    else if (obsStatus.mic === 'error') { pm.textContent = 'Mikrofon hatası'; pm.className = 'pill bad'; }
    else { pm.textContent = 'Mikrofon'; pm.className = 'pill'; }
    let note = '';
    if (S.micSource !== 'tab' && overlays && obsStatus && obsStatus.mic === 'error') note = '⚠️ ' + obsStatus.micMessage;
    if (S.micSource === 'tab' && localMic.err) note = '⚠️ ' + localMic.err;
    if (overlays && obsStatus && obsStatus.characterError) note = '⚠️ Karakter: ' + obsStatus.characterError;
    if (note) $('sourceNote').textContent = note;
    const pn = $('previewNote');
    pn.textContent = !previewOn ? 'Önizleme kapalı.' : (S.micSource !== 'tab' && overlays)
      ? 'OBS\'teki karakterle aynı sesi duyuyor.'
      : 'OBS bağlı değil, önizleme bu pencerenin mikrofonunu kullanıyor.';
  }

  // ------------------------------------------------------------ seviye göstergesi
  let mouthN = 0;
  let heardVoice = false;
  function showLevel(db, mouth, talking, viseme, expr, act) {
    if (window.__calibTap) window.__calibTap(db);
    markActive(expr, act);
    if (talking && !heardVoice) { heardVoice = true; renderSetup(); }
    $('miniFill').style.width = dbToPct(db) + '%';
    $('miniTalk').textContent = talking ? 'Konuşuyor' : 'Sessiz';
    $('meterFill').style.width = dbToPct(db) + '%';
    $('meterFill').classList.toggle('talk', !!talking);
    $('dbText').textContent = db <= -99 ? '— dB' : fmtDb(db);
    $('talkText').textContent = talking ? 'Konuşuyor' + (viseme ? ' · ' + viseme : '') : 'Sessiz';
    $('talkText').classList.toggle('on', !!talking);
    const n = currentMouthLevels();
    const dots = $('mouthDots');
    if (n !== mouthN) { dots.innerHTML = ''; for (let i = 1; i < n; i++) dots.append(document.createElement('i')); mouthN = n; }
    [...dots.children].forEach((d, i) => d.classList.toggle('on', mouth > i));
  }
  function previewWin() { const f = $('preview'); return previewOn && f.contentWindow ? f.contentWindow : null; }
  function currentMouthLevels() {
    try { const w = previewWin(); return w && w.__chibi ? w.__chibi.anim.mouthLevels : 4; } catch (e) { return 4; }
  }
  function feedPreview(db, sp) { const w = previewWin(); if (w) w.postMessage({ type: 'level', db, sp: sp || null }, location.origin); }

  // ------------------------------------------------------------ bu sekmenin mikrofonu
  const WORKLET = `class L extends AudioWorkletProcessor{constructor(){super();this.s=0;this.n=0;this.w=Math.round(sampleRate*0.012)}
  process(i){const c=i[0]&&i[0][0];if(c){for(let k=0;k<c.length;k++)this.s+=c[k]*c[k];this.n+=c.length;
  if(this.n>=this.w){const ms=this.s/this.n;this.port.postMessage(ms>1e-12?10*Math.log10(ms):-100);this.s=0;this.n=0}}return true}}
  registerProcessor('chibi-level',L);`;
  const localMic = { ctx: null, stream: null, key: null, ok: false, err: '', db: -100 };
  function needLocal() { return S.micSource === 'tab' || (previewOn && !overlays); }
  async function updateLocalMic() {
    const want = needLocal() ? (S.micSource === 'tab' ? 'tab|' + (S.tabDeviceId || '') : 'pv|' + (S.deviceLabel || '')) : null;
    if (want === localMic.key) return;
    stopLocalMic(); localMic.key = want;
    if (!want) return;
    try {
      const base = { echoCancellation: false, noiseSuppression: false, autoGainControl: false, channelCount: 1 };
      let stream = null;
      const devs = async () => (await navigator.mediaDevices.enumerateDevices()).filter((d) => d.kind === 'audioinput');
      if (S.micSource === 'tab' && S.tabDeviceId) {
        try { stream = await navigator.mediaDevices.getUserMedia({ audio: Object.assign({ deviceId: { exact: S.tabDeviceId } }, base) }); } catch (e) {}
      }
      if (!stream && S.micSource !== 'tab' && S.deviceLabel) {
        const d = (await devs()).find((x) => x.label === S.deviceLabel);
        if (d) try { stream = await navigator.mediaDevices.getUserMedia({ audio: Object.assign({ deviceId: { exact: d.deviceId } }, base) }); } catch (e) {}
      }
      if (!stream) stream = await navigator.mediaDevices.getUserMedia({ audio: base });
      if (localMic.key !== want) { stream.getTracks().forEach((t) => t.stop()); return; }
      const ctx = new AudioContext({ latencyHint: 'interactive' });
      const blobUrl = URL.createObjectURL(new Blob([WORKLET], { type: 'text/javascript' }));
      await ctx.audioWorklet.addModule(blobUrl);
      const src = ctx.createMediaStreamSource(stream);
      const node = new AudioWorkletNode(ctx, 'chibi-level', { numberOfInputs: 1, numberOfOutputs: 1, channelCount: 1 });
      const mute = ctx.createGain(); mute.gain.value = 0;
      src.connect(node).connect(mute).connect(ctx.destination);
      const an = ctx.createAnalyser(); an.fftSize = 1024; an.smoothingTimeConstant = 0.2; src.connect(an);
      const fbuf = new Float32Array(an.frequencyBinCount);
      let lastPost = 0;
      node.port.onmessage = (e) => {
        const db = e.data; localMic.db = db;
        const now = performance.now();
        const sp = S.visemes.enabled && db > S.thresholdDb ? window.Chibi.spectrumBands(an, fbuf, ctx.sampleRate).map((v) => +v.toFixed(3)) : null;
        if (S.micSource === 'tab' && now - lastPost > 18) {
          lastPost = now;
          fetch('/api/level', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ db: Math.round(db * 10) / 10, sp }) }).catch(() => {});
        }
        if (levelSource() === 'local') {
          feedPreview(db, sp);
          let st = null; try { const w = previewWin(); st = w && w.__chibi && w.__chibi.state; } catch (x) {}
          showLevel(db, st ? st.mouth : 0, st ? st.talking : db > S.thresholdDb, st && st.viseme, st && st.expr, st && st.act);
        }
      };
      if (ctx.state !== 'running') await ctx.resume().catch(() => {});
      Object.assign(localMic, { ctx, stream, ok: true, err: '' });
      localDevices = (await devs()).map((d) => ({ id: d.deviceId, label: d.label }));
    } catch (e) {
      localMic.ok = false;
      localMic.err = e && e.name === 'NotAllowedError' ? 'Mikrofon izni verilmedi. Pencerenin üstündeki izin isteğinden ya da kilit simgesinden izin ver.' : 'Mikrofon açılamadı: ' + (e.message || e.name);
      localMic.key = null;
    }
    renderUI();
  }
  function stopLocalMic() {
    if (localMic.stream) localMic.stream.getTracks().forEach((t) => t.stop());
    if (localMic.ctx) localMic.ctx.close().catch(() => {});
    Object.assign(localMic, { ctx: null, stream: null, ok: false });
  }
  function restartLocalMic() { localMic.key = '__'; updateLocalMic(); }
  function levelSource() { return S.micSource === 'tab' || !overlays ? 'local' : 'obs'; }
  // Tarayıcılar ses başlatmak için etkileşim isteyebilir
  document.addEventListener('click', () => { if (localMic.ctx && localMic.ctx.state !== 'running') localMic.ctx.resume(); }, true);

  // ------------------------------------------------------------ önizleme
  function renderPreview() {
    $('tPreview').checked = previewOn;
    $('previewBox').classList.toggle('off', !previewOn);
    const f = $('preview');
    if (previewOn && !f.src) f.src = '/overlay?preview=1';
    if (!previewOn && f.src) f.removeAttribute('src');
  }
  $('tPreview').addEventListener('change', () => {
    previewOn = $('tPreview').checked;
    try { localStorage.setItem('chibi.preview', previewOn ? '1' : '0'); } catch (e) {}
    renderPreview(); renderUI(); updateLocalMic();
  });

  // ------------------------------------------------------------ sunucu olayları
  const es = new EventSource('/api/events?role=settings');
  // Sunucu yeniden bağlandığında sürüm değiştiyse (güncelleme sonrası) paneli yenile
  let loadedVersion = null;
  es.onopen = async () => {
    if ($('pillSave').textContent === 'Sunucuya ulaşılamadı') $('pillSave').textContent = 'Kaydedildi';
    try { const v = (await (await fetch('/api/info', { cache: 'no-store' })).json()).version; if (loadedVersion && v !== loadedVersion) location.reload(); loadedVersion = v; } catch (e) {}
  };
  es.onerror = () => { $('pillObs').textContent = 'Sunucu kapalı'; $('pillObs').className = 'pill bad'; };
  es.onmessage = (ev) => {
    let m; try { m = JSON.parse(ev.data); } catch (e) { return; }
    if (m.type === 'settings') {
      const js = JSON.stringify(m.settings);
      if (js !== lastSent && performance.now() - lastEdit > 800) { S = mergeS(m.settings); lastSent = js; renderUI(); renderChars(); updateLocalMic(); }
    } else if (m.type === 'presence') {
      overlays = m.overlays; if (!overlays) obsStatus = null;
      renderUI(); updateLocalMic();
    } else if (m.type === 'report') {
      const r = m.report;
      if (r.kind === 'level') {
        if (levelSource() === 'obs') { showLevel(r.db, r.mouth, r.talking, r.viseme, r.expr, r.act); feedPreview(r.db, r.sp); }
      } else if (r.kind === 'devices') { obsDevices = r.list || []; obsCurrent = r.current; renderUI(); }
      else if (r.kind === 'status') {
        obsStatus = r;
        $('perfText').textContent = overlays
          ? 'OBS\'te ' + r.fps + ' FPS çalışıyor, kare başına ortalama ' + r.ms + ' ms işlem (' + (r.ms < 1 ? 'çok hafif' : r.ms < 4 ? 'hafif' : 'yüksek') + ').'
          : 'OBS kaynağı bağlanınca ölçümler burada görünür.';
        renderPills();
      }
    } else if (m.type === 'update') {
      window.dispatchEvent(new CustomEvent('chibi-update', { detail: m }));
    } else if (m.type === 'kick' || m.type === 'kickEvent') {
      window.dispatchEvent(new CustomEvent('chibi-kick', { detail: m }));
    } else if (m.type === 'chars') {
      loadChars(); capsFor = null; loadCaps();
    } else if (m.type === 'hotkeys') {
      hkState = m; renderHotkeys();
    } else if (m.type === 'reload') {
      const f = $('preview'); if (f.src) f.contentWindow.location.reload();
    }
  };

  // ------------------------------------------------------------ tepkiler
  let capsFor = null, caps = null;
  async function loadCaps() {
    if (capsFor === S.character) return;
    capsFor = S.character;
    if (!S.character) { caps = null; renderTriggers(); return; }
    try { caps = await (await fetch('/characters/' + encodeURIComponent(S.character) + '/character.json', { cache: 'no-cache' })).json(); } catch (e) { caps = null; }
    renderTriggers();
  }
  function trigBtn(label, kind, id) {
    const w = document.createElement('span'); w.className = 'tb';
    const b = document.createElement('button'); b.className = 'ghost'; b.textContent = label;
    b.dataset.trig = kind + ':' + id; w.append(b);
    if (id !== '__none') {
      const hk = document.createElement('button'); hk.className = 'ico pro'; hk.textContent = '⌨'; hk.title = 'Kısayol ata'; hk.setAttribute('aria-label', label + ' için kısayol ata');
      hk.onclick = (e) => { e.stopPropagation(); captureHotkey({ kind, id, label }); };
      const sd = document.createElement('button'); sd.className = 'ico pro'; sd.textContent = '🔗'; sd.title = 'Stream Deck adresini kopyala'; sd.setAttribute('aria-label', label + ' için Stream Deck adresini kopyala');
      sd.onclick = (e) => { e.stopPropagation(); copyText(doURL(kind, id)); toast('Stream Deck adresi kopyalandı'); };
      const cur = (S.hotkeys || []).find((h) => h.kind === kind && h.id === id);
      if (cur) { const k = document.createElement('small'); k.className = 'hkhint'; k.textContent = cur.keys; w.append(k); }
      w.append(hk, sd);
    }
    return w;
  }
  function renderTriggers() {
    const c = caps || {};
    const ex = c.expressions || {}, ac = c.actions || {};
    const te = $('trigExpr'); te.innerHTML = '';
    const ek = Object.keys(ex);
    if (ek.length) {
      const l = document.createElement('div'); l.className = 'lbl'; l.textContent = 'Mimikler'; te.append(l);
      for (const k of ek) te.append(trigBtn(ex[k].name || k, 'expression', k));
      te.append(trigBtn('Normal yüz', 'expression', '__none'));
    }
    $('exprDurField').style.display = ek.length ? '' : 'none';
    const ta = $('trigAct'); ta.innerHTML = '';
    const ak = Object.keys(ac);
    if (ak.length) {
      const l = document.createElement('div'); l.className = 'lbl'; l.textContent = 'Aksiyonlar'; ta.append(l);
      for (const k of ak) ta.append(trigBtn(ac[k].name || k, 'action', k));
    }
    const layers = c.layers || [];
    const hasBrow = layers.some((l) => l.type === 'brow' || l.type === 'brows') || (c.frames || []).some((f) => f.brows === 'up');
    const tm = $('trigMotion'); tm.innerHTML = '';
    const l2 = document.createElement('div'); l2.className = 'lbl'; l2.textContent = 'Hareketler'; tm.append(l2);
    tm.append(trigBtn('Zıpla', 'motion', 'jump'));
    if (hasBrow) tm.append(trigBtn('Kaş kaldır', 'motion', 'brow'));
    $('browBlock').style.display = hasBrow ? '' : 'none';
    renderAutoSelects(); renderIdleActs();
    const eyes = layers.find((l) => l.type === 'eyes');
    const hasWink = !!(eyes && eyes.states && eyes.states[(c.blink && c.blink.wink && c.blink.wink.state) || 'wink']);
    $('winkField').style.display = hasWink ? '' : 'none';
    const mouth = layers.find((l) => l.type === 'mouth');
    const hasVis = !!(mouth && mouth.visemes && Object.keys(mouth.visemes).length);
    $('visRow').style.display = hasVis ? '' : 'none';
    $('visNote').textContent = hasVis ? Object.keys(mouth.visemes).length + ' ağız şekli var' : 'bu karakterde ağız şekilleri yok';
    const hasHair = layers.some((l) => l.type === 'hair'), hasGaze = layers.some((l) => l.type === 'gaze');
    $('hairRow').style.display = hasHair ? '' : 'none';
    $('gazeRow').style.display = hasGaze ? '' : 'none';
    document.querySelectorAll('.sub[data-for="tHair"]').forEach((e) => (e.style.display = hasHair ? '' : 'none'));
    document.querySelectorAll('.sub[data-for="tGaze"]').forEach((e) => (e.style.display = hasGaze ? '' : 'none'));
    $('gazeNote').textContent = hasGaze ? '' : 'bu karakterde yok';
    window.dispatchEvent(new Event('chibi-caps'));
  }
  document.addEventListener('click', (e) => {
    const b = e.target.closest('[data-trig]'); if (!b) return;
    const i = b.dataset.trig.indexOf(':');
    const kind = b.dataset.trig.slice(0, i), id = b.dataset.trig.slice(i + 1);
    const opts = kind === 'throw' ? { count: 1 } : kind === 'rain' ? { count: 12 } : { duration: S.exprDuration };
    fetch('/api/trigger', { method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ kind: kind === 'rain' ? 'throw' : kind, id, opts }) }).catch(() => {});
  });
  let origin = location.origin;
  const doURL = (kind, id) => origin + '/api/do?kind=' + encodeURIComponent(kind) + '&id=' + encodeURIComponent(id);
  let lastMark = '';
  function markActive(expr, act) {
    const key = (expr || '') + '|' + (act || '');
    if (key === lastMark) return; lastMark = key;
    document.querySelectorAll('[data-trig]').forEach((b) => b.classList.toggle('active',
      b.dataset.trig === 'expression:' + expr || b.dataset.trig === 'action:' + act));
  }

  // ------------------------------------------------------------ düğmeler
  const post = (u) => fetch(u, { method: 'POST' }).catch(() => {});
  $('btnFolder').onclick = () => post('/api/open-folder');
  $('btnRescan').onclick = () => loadChars();
    $('btnReload').onclick = () => { post('/api/reload'); loadChars(); capsFor = null; loadCaps(); };
  // ------------------------------------------------------------ v2: sekmeler, mod, canlılık, kısayollar
  function copyText(t) {
    if (navigator.clipboard && navigator.clipboard.writeText) return navigator.clipboard.writeText(t).catch(() => fallbackCopy(t));
    fallbackCopy(t);
  }
  function fallbackCopy(t) { const ta = document.createElement('textarea'); ta.value = t; document.body.append(ta); ta.select(); document.execCommand('copy'); ta.remove(); }
  let toastT = null;
  function toast(t, bad) { const el = $('toast'); el.textContent = t; el.className = 'toast on' + (bad ? ' bad' : ''); clearTimeout(toastT); toastT = setTimeout(() => (el.className = 'toast'), 2600); }
  window.__toast = toast;

  // sekmeler
  const TABS = ['karakter', 'hareket', 'yayin', 'ayarlar'];
  function showTab(t, noScroll) {
    if (!TABS.includes(t)) t = 'karakter';
    $('shell').dataset.tab = t;
    for (const k of TABS) {
      $('tab-' + k).hidden = k !== t;
      $('tb-' + k).setAttribute('aria-selected', k === t ? 'true' : 'false');
      $('tb-' + k).tabIndex = k === t ? 0 : -1;
    }
    try { localStorage.setItem('mimic.tab2', t); } catch (e) {}
    if (location.hash !== '#' + t) history.replaceState(null, '', '#' + t);
    if (!noScroll) window.scrollTo({ top: 0 });
  }
  window.__showTab = showTab;
  document.querySelectorAll('.tabs [data-tab]').forEach((b) => b.addEventListener('click', () => showTab(b.dataset.tab)));
  document.querySelector('.tabs').addEventListener('keydown', (e) => {
    if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return;
    const i = TABS.indexOf($('shell').dataset.tab), n = TABS[(i + (e.key === 'ArrowRight' ? 1 : TABS.length - 1)) % TABS.length];
    showTab(n); $('tb-' + n).focus();
  });
  document.addEventListener('click', (e) => { const a = e.target.closest('[data-go]'); if (a) { e.preventDefault(); showTab(a.dataset.go); } });
  window.addEventListener('hashchange', () => showTab(location.hash.slice(1), true));
  try { localStorage.removeItem('mimic.tab'); localStorage.removeItem('mimic.mode'); } catch (e) {}
  showTab(location.hash.slice(1) || (() => { try { return localStorage.getItem('mimic.tab2'); } catch (e) { return null; } })() || 'karakter', true);

  // otomatik mimik seçimleri (karakterin mimiklerinden)
  function renderAutoSelects() {
    const ex = (caps && caps.expressions) || {};
    for (const [sel, path] of [['sAutoLaugh', 'auto.laugh.expr'], ['sAutoShout', 'auto.shout.expr'], ['sAutoSilence', 'auto.silence.expr']]) {
      const el = $(sel), cur = path.split('.').reduce((o, k) => o[k], S);
      const opts = Object.entries(ex).map(([k, v]) => [k, v.name || k]);
      if (cur && !ex[cur]) opts.push([cur, cur + ' (bu karakterde yok)']);
      const key = JSON.stringify(opts) + cur;
      if (el.dataset.key === key) continue;
      el.dataset.key = key; el.innerHTML = '';
      if (!opts.length) { const o = document.createElement('option'); o.textContent = 'bu karakterde mimik yok'; o.value = cur || ''; el.append(o); el.disabled = true; continue; }
      el.disabled = false;
      for (const [v, l] of opts) { const o = document.createElement('option'); o.value = v; o.textContent = l; el.append(o); }
      el.value = cur;
    }
  }
  // boşta aksiyonları
  function renderIdleActs() {
    const box = $('idleActs'); const ac = (caps && caps.actions) || {};
    const list = Object.entries(ac).filter(([, a]) => a.mode !== 'toggle');
    const chosen = S.idle.actions && Array.isArray(S.idle.actions[S.character]) ? S.idle.actions[S.character]
      : list.filter(([, a]) => a.idle !== false).map(([k]) => k);
    const key = JSON.stringify([list.map((x) => x[0]), chosen, S.character]);
    if (box.dataset.key === key) return; box.dataset.key = key;
    box.innerHTML = '';
    if (!list.length) { box.innerHTML = '<p class="note">Bu karakterde boştayken oynatılabilecek aksiyon yok (aç/kapa türü aksiyonlar kendiliğinden oynamaz).</p>'; return; }
    const lab = document.createElement('div'); lab.className = 'lbl'; lab.textContent = 'Hangi aksiyonlar'; box.append(lab);
    for (const [k, a] of list) {
      const l = document.createElement('label'); l.className = 'chk';
      const cb = document.createElement('input'); cb.type = 'checkbox'; cb.checked = chosen.includes(k);
      cb.onchange = () => {
        const cur = new Set(chosen); cb.checked ? cur.add(k) : cur.delete(k);
        S.idle.actions = Object.assign({}, S.idle.actions, { [S.character]: [...cur] }); renderUI(); save();
      };
      l.append(cb, document.createTextNode(' ' + (a.name || k))); box.append(l);
    }
  }

  // kısayollar
  let hkState = null;
  const KIND_TR = { expression: 'Mimik', action: 'Aksiyon', motion: 'Hareket', character: 'Karakter', throw: 'Fırlat', rain: 'Yağmur' };
  const throwName = (id) => { if (!id || id === '*') return 'rastgele'; const it = (S.throw.items || []).find((x) => x.id === id); return it ? it.name : id; };
  function hkLabel(h) {
    if (h.kind === 'character') { const c = chars.find((x) => x.id === h.id); return 'Karaktere geç: ' + (c ? c.name : h.id); }
    if (h.kind === 'throw' || h.kind === 'rain') return KIND_TR[h.kind] + ': ' + throwName(h.id);
    const c = caps || {}, src = h.kind === 'expression' ? c.expressions : h.kind === 'action' ? c.actions : null;
    const n = src && src[h.id] ? src[h.id].name : h.id === 'jump' ? 'Zıpla' : h.id === 'brow' ? 'Kaş kaldır' : h.id;
    return (KIND_TR[h.kind] || h.kind) + ': ' + n;
  }
  function renderHotkeys() {
    const box = $('hkList'); box.innerHTML = '';
    const list = S.hotkeys || [];
    const failed = new Set((hkState && hkState.failed) || []);
    if (!list.length) box.innerHTML = '<p class="note">Henüz kısayol yok. Yukarıdaki düğmelerin yanındaki ⌨ simgesiyle ya da “Kısayol ekle” ile atayabilirsin.</p>';
    list.forEach((h, i) => {
      const r = document.createElement('div'); r.className = 'hk' + (failed.has(h.keys) ? ' bad' : '');
      const k = document.createElement('kbd'); k.textContent = h.keys;
      const t = document.createElement('span'); t.textContent = hkLabel(h) + (failed.has(h.keys) ? ' — kullanılamıyor (başka program kullanıyor olabilir)' : '');
      const del = document.createElement('button'); del.className = 'link'; del.textContent = 'Sil';
      del.onclick = () => { S.hotkeys = list.filter((_, j) => j !== i); renderUI(); save(); renderHotkeys(); renderTriggers(); window.dispatchEvent(new Event('chibi-hotkeys')); };
      r.append(k, t, del); box.append(r);
    });
    $('hkStatus').textContent = hkState && hkState.supported === false ? 'Kısayollar yalnızca Windows uygulamasında çalışır.' : '';
    $('hkStatus').hidden = !$('hkStatus').textContent;
  }
  const CODE = (e) => {
    const c = e.code;
    if (/^Key[A-Z]$/.test(c)) return c.slice(3);
    if (/^Digit\d$/.test(c)) return c.slice(5);
    if (/^F\d{1,2}$/.test(c)) return c;
    if (/^Numpad\d$/.test(c)) return 'Num' + c.slice(6);
    const m = { Space: 'Space', Enter: 'Enter', Tab: 'Tab', PageUp: 'PageUp', PageDown: 'PageDown', End: 'End', Home: 'Home', ArrowLeft: 'Left', ArrowUp: 'Up',
      ArrowRight: 'Right', ArrowDown: 'Down', Insert: 'Insert', Delete: 'Delete', Minus: 'Minus', Equal: 'Equal', Comma: 'Comma', Period: 'Period',
      Pause: 'Pause', ScrollLock: 'ScrollLock', NumpadAdd: 'NumAdd', NumpadSubtract: 'NumSub', NumpadMultiply: 'NumMul', NumpadDivide: 'NumDiv' };
    return m[c] || null;
  };
  function captureHotkey(target) {
    const box = $('toast'); box.className = 'toast on cap';
    box.textContent = (target ? target.label + ' için ' : '') + 'kısayol tuşlarına bas (ör. Ctrl+Alt+1). Vazgeçmek için Esc.';
    const onKey = (e) => {
      e.preventDefault(); e.stopPropagation();
      if (e.key === 'Escape') return done();
      const k = CODE(e); if (!k) return;
      const mods = [e.ctrlKey && 'Ctrl', e.altKey && 'Alt', e.shiftKey && 'Shift', e.metaKey && 'Win'].filter(Boolean);
      if (!mods.length && !/^(F\d+|Num\d|Pause|ScrollLock)$/.test(k)) { box.textContent = 'Ctrl, Alt ya da Shift ile birlikte bas. F tuşları tek başına da olur.'; return; }
      const keys = mods.concat(k).join('+');
      done();
      if (!target) { pickTarget(keys); return; }
      S.hotkeys = (S.hotkeys || []).filter((h) => h.keys !== keys && !(h.kind === target.kind && h.id === target.id)).concat([{ keys, kind: target.kind, id: target.id }]);
      renderUI(); save(); renderHotkeys(); renderTriggers(); window.dispatchEvent(new Event('chibi-hotkeys')); toast(keys + ' artık: ' + target.label);
    };
    const done = () => { window.removeEventListener('keydown', onKey, true); box.className = 'toast'; };
    window.addEventListener('keydown', onKey, true);
  }
  // Kısayol hedefi seçme penceresi
  function modal(title, groups, onPick) {
    $('modalTitle').textContent = title;
    const body = $('modalBody'); body.innerHTML = '';
    for (const [head, list] of groups) {
      if (!list.length) continue;
      body.append(Object.assign(document.createElement('div'), { className: 'pickhead', textContent: head }));
      for (const o of list) {
        const b = document.createElement('button'); b.className = 'pick'; b.textContent = o.label;
        b.onclick = () => { close(); onPick(o); }; body.append(b);
      }
    }
    const close = () => { $('modal').hidden = true; document.removeEventListener('keydown', esc, true); };
    const esc = (e) => { if (e.key === 'Escape') close(); };
    document.addEventListener('keydown', esc, true);
    $('modalCancel').onclick = close;
    $('modal').onclick = (e) => { if (e.target === $('modal')) close(); };
    $('modal').hidden = false;
    const first = body.querySelector('button'); if (first) first.focus();
  }
  window.__modal = modal;
  function pickTarget(keys) {
    const c = caps || {};
    const items = (S.throw.items || []).filter((i) => !i.off);
    modal(keys + ' neyi tetiklesin?', [
      ['Mimikler', Object.entries(c.expressions || {}).map(([k, v]) => ({ kind: 'expression', id: k, label: v.name || k }))],
      ['Aksiyonlar', Object.entries(c.actions || {}).map(([k, v]) => ({ kind: 'action', id: k, label: v.name || k }))],
      ['Hareketler', [{ kind: 'motion', id: 'jump', label: 'Zıpla' }]],
      ['Fırlatma', [{ kind: 'throw', id: '*', label: 'Rastgele nesne fırlat' }, { kind: 'rain', id: '*', label: 'Nesne yağmuru' }]
        .concat(items.map((i) => ({ kind: 'throw', id: i.id, label: 'Fırlat: ' + i.name })))],
      ['Karaktere geç', chars.filter((x) => !x.error).map((x) => ({ kind: 'character', id: x.id, label: x.name }))],
    ], (o) => {
      S.hotkeys = (S.hotkeys || []).filter((h) => h.keys !== keys).concat([{ keys, kind: o.kind, id: o.id }]);
      renderUI(); save(); renderHotkeys(); renderTriggers(); window.dispatchEvent(new Event('chibi-hotkeys')); toast(keys + ' artık: ' + o.label);
    });
  }
  $('hkAdd').onclick = () => captureHotkey(null);
  window.addEventListener('chibi-caps', renderHotkeys);

  // otomatik mikrofon ayarı: 3 sn sessizlik + 5 sn konuşma
  $('btnCalib').onclick = async () => {
    const btn = $('btnCalib'); if (btn.disabled) return; btn.disabled = true;
    const samples = [];
    const tap = (db) => samples.push({ t: performance.now(), db });
    calibTap = tap;
    const t0 = performance.now();
    const note = $('calibNote');
    const tick = setInterval(() => {
      const el = (performance.now() - t0) / 1000;
      note.textContent = el < 3 ? 'Sus… ' + Math.ceil(3 - el) : el < 8 ? 'Şimdi normal sesinle konuş… ' + Math.ceil(8 - el) : 'Hesaplanıyor…';
    }, 200);
    await new Promise((r) => setTimeout(r, 8200));
    clearInterval(tick); calibTap = null; btn.disabled = false;
    const q = (arr, p) => { const a = arr.slice().sort((x, y) => x - y); return a.length ? a[Math.min(a.length - 1, Math.floor(p * a.length))] : null; };
    const quiet = samples.filter((s) => s.t - t0 < 3000).map((s) => s.db), talk = samples.filter((s) => s.t - t0 > 3400).map((s) => s.db);
    const noise = q(quiet, 0.9), voice = q(talk, 0.85);
    if (noise == null || voice == null || voice - noise < 8) { note.textContent = 'Konuşma ile sessizlik ayırt edilemedi. Doğru mikrofonun seçili olduğunu kontrol edip tekrar dene.'; return; }
    S.thresholdDb = Math.round(Math.min(voice - 12, noise + Math.max(4, (voice - noise) * 0.25)));
    S.fullDb = Math.round(Math.max(S.thresholdDb + 6, voice - 2));
    renderUI(); save();
    note.textContent = 'Ayarlandı: eşik ' + S.thresholdDb + ' dB, ağız tam açık ' + S.fullDb + ' dB.'; heardVoice = true; renderSetup();
  };
  let calibTap = null;
  window.__calibTap = (db) => { if (calibTap) calibTap(db); };

  // sürükle-bırak: .mimic dosyası ya da paket klasörü
  let dragN = 0;
  window.addEventListener('dragenter', (e) => {
    if (!e.dataTransfer || ![...e.dataTransfer.types].includes('Files')) return;
    dragN++;
    if (!(window.__wizard && window.__wizard.slotsOpen())) $('dropveil').classList.add('on');
  });
  window.addEventListener('mimic-drop-done', () => { dragN = 0; $('dropveil').classList.remove('on'); });
  window.addEventListener('dragleave', () => { if (--dragN <= 0) { dragN = 0; $('dropveil').classList.remove('on'); } });
  window.addEventListener('dragover', (e) => e.preventDefault());
  window.addEventListener('drop', async (e) => {
    e.preventDefault(); dragN = 0; $('dropveil').classList.remove('on');
    const dt = e.dataTransfer; if (!dt) return;
    const fl = [...dt.files];
    if (fl.length === 1 && /\.(mimic|zip)$/i.test(fl[0].name)) { importMimic(fl[0]); return; }
    if (window.__wizard) { showTab('karakter'); window.__wizard.fromDataTransfer(dt); }
  });
  async function importMimic(file) {
    const withReact = confirm('"' + file.name + '" içe aktarılıyor.\n\nDosyadaki tepkiler (Kick olayları, komutlar, kısayollar) da senin ayarlarının yerine geçsin mi?\n\nTamam: tepkiler de gelsin\nİptal: sadece karakter');
    try {
      const r = await fetch('/api/chars/import' + (withReact ? '?reactions=1' : ''), { method: 'POST', body: file });
      if (!r.ok) throw new Error(await r.text());
      const j = await r.json();
      await loadChars(); set('character', j.id); showTab('karakter');
      toast('Karakter eklendi: ' + j.id);
    } catch (e) { toast('İçe aktarılamadı: ' + e.message, true); }
  }
  $('btnImportMimic').onclick = () => $('fileMimic').click();
  $('fileMimic').onchange = () => { const f = $('fileMimic').files[0]; if (f) importMimic(f); $('fileMimic').value = ''; };
  window.__settings.reloadChars = loadChars;
  window.__settings.select = (id) => set('character', id);
  $('btnReset').onclick = () => {
    if (!confirm('Bütün ayarlar ilk hâline dönsün mü?\n\nKarakterlerin, Kick kanalın, komutların, kısayolların ve fırlatma nesnelerin korunur.')) return;
    const keep = { character: S.character, kick: S.kick, throw: S.throw, hotkeys: S.hotkeys };
    S = mergeS(keep); renderUI(); save(); restartLocalMic();
  };
  document.querySelectorAll('[data-copy]').forEach((b) => b.addEventListener('click', async () => {
    const t = $(b.dataset.copy).textContent;
    try { await navigator.clipboard.writeText(t); } catch (e) {
      const r = document.createRange(); r.selectNodeContents($(b.dataset.copy)); const s = getSelection(); s.removeAllRanges(); s.addRange(r); document.execCommand('copy');
    }
    const o = b.textContent; b.textContent = 'Kopyalandı'; setTimeout(() => (b.textContent = o), 1200);
    if (b.dataset.copy === 'url') { try { localStorage.setItem('mimic.copiedUrl', '1'); } catch (e) {} }
  }));

  // ------------------------------------------------------------ başlat
  (async () => {
    try {
      const info = await (await fetch('/api/info')).json();
      document.querySelector('.brand .by').title = 'sürüm ' + info.version;
      $('verNote').textContent = 'mimic ' + info.version;
      $('url').textContent = info.overlayURL;
      origin = info.overlayURL.replace(/\/overlay$/, '');

    } catch (e) {}
    try { const s = await (await fetch('/api/settings', { cache: 'no-store' })).json(); S = mergeS(s); lastSent = JSON.stringify(s); } catch (e) {}
    await loadChars();
    renderPreview(); renderUI(); updateLocalMic(); renderHotkeys();
  })();
})();
