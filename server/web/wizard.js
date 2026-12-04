// mimic by buto — yeni karakter: görselleri kutulara yerleştir (ya da hazır paketi toptan yükle)
(function () {
  'use strict';
  const $ = (id) => document.getElementById(id);
  const { classify, roleLabel, EXPR_LABEL } = window.MimicClassify;
  const toast = (t, b) => window.__toast && window.__toast(t, b);
  const ex = (n) => '/static/ex_' + n + '.webp';
  let worker = null;

  // ------------------------------------------------------------ kutu tanımları
  const EYE_CRIT = 'Ağız kapalı kalsın, sadece göz kapakları değişsin.';
  const MOUTH_CRIT = 'Gözler açık kalsın, sadece ağzın şekli değişsin.';
  const EXPR_CRIT = 'Kaş, göz ve ağız değişebilir. Baş, saç ve gövde aynı kalsın. Emoji, yazı ya da ter damlası gibi semboller ekleme.';
  const GROUPS = [
    { id: 'need', title: 'Olmazsa olmaz', tag: 'Zorunlu', big: true,
      desc: 'Karakterin konuşması ve göz kırpması için bu üç görsel yeter. Önce düz pozu koy, diğer kutular ona göre kontrol edilir.',
      slots: [
        { role: 'rest', title: 'Düz poz', ex: 'rest', what: 'Karakterin temel hâli: gözler açık, ağız kapalı, dümdüz bakıyor. Diğer bütün görseller bunun kopyası olacak.',
          crit: 'Karakterin tamamı kadrajda ve kenarlara değmiyor. Saç ve gövde dahil her şey burada nasıl duruyorsa diğerlerinde de öyle durmalı.' },
        { role: 'eye:closed', title: 'Gözler kapalı', ex: 'eyes_closed', what: 'Düz pozun aynısı, sadece iki göz de rahatça kapalı. Göz kırparken bu kare görünür.', crit: EYE_CRIT },
        { role: 'mouth:A', title: 'Ağız açık', ex: 'mouth_A', what: 'Düz pozun aynısı, sadece ağız “A” der gibi açık. Konuşurken bu kare görünür.', crit: MOUTH_CRIT + ' Ağzı yüzüne göre abartma.' },
      ] },
    { id: 'eyes', title: 'Daha canlı gözler', tag: 'İsteğe bağlı',
      desc: 'Göz kırpma bu ara karelerle yumuşar. Tek göz kırpma koyarsan karakter ara sıra göz kırpar.',
      slots: [
        { role: 'eye:half', title: 'Gözler yarı kapalı', ex: 'eyes_half', what: 'Göz kapakları yarıya kadar inmiş.', crit: EYE_CRIT },
        { role: 'eye:squint', title: 'Gözler kısık', ex: 'eyes_squint', what: 'Neredeyse kapalı, ince bir çizgi kalmış.', crit: EYE_CRIT },
        { role: 'eye:wink', title: 'Tek göz kırpma', ex: 'eyes_wink', what: 'Bir göz kapalı, diğeri açık.', crit: EYE_CRIT },
      ] },
    { id: 'mouth', title: 'Konuşma ağızları', tag: 'İsteğe bağlı',
      desc: 'Ağız, çıkardığın sese göre farklı şekil alır. Hepsini koymak zorunda değilsin; hangileri varsa onlar kullanılır.',
      slots: [
        { role: 'mouth:E', title: 'E sesi', ex: 'mouth_E', what: 'Ağız yana gerilmiş, dişler hafifçe görünüyor.', crit: MOUTH_CRIT },
        { role: 'mouth:I', title: 'I ve İ sesi', ex: 'mouth_I', what: 'Ağız az açık ve yana gergin.', crit: MOUTH_CRIT },
        { role: 'mouth:O', title: 'O ve Ö sesi', ex: 'mouth_O', what: 'Dudaklar yuvarlak, ağız orta açık.', crit: MOUTH_CRIT },
        { role: 'mouth:U', title: 'U ve Ü sesi', ex: 'mouth_U', what: 'Dudaklar küçük ve büzük.', crit: MOUTH_CRIT },
        { role: 'mouth:MBP', title: 'M, B, P sesi', ex: 'mouth_MBP', what: 'Dudaklar birbirine bastırılmış. Kelime aralarında görünür.', crit: MOUTH_CRIT },
        { role: 'mouth:FV', title: 'F ve V sesi', ex: 'mouth_FV', what: 'Üst dişler alt dudağa değiyor.', crit: MOUTH_CRIT },
        { role: 'mouth:L', title: 'L sesi', ex: 'mouth_L', what: 'Ağız hafif açık, dilin ucu üst dişlerin arkasında.', crit: MOUTH_CRIT },
      ] },
    { id: 'expr', title: 'Mimikler', tag: 'İsteğe bağlı', custom: true,
      desc: 'Kick olaylarında, fırlatmada ve sesinden otomatik mimikte kullanılır. Neşeli, şaşkın ve sıkkın otomatik mimiklerde varsayılan olarak seçilidir.',
      slots: ['neseli', 'saskin', 'kizgin', 'uzgun', 'utangac', 'supheci', 'sikkin', 'endiseli'].map((k) => (
        { role: 'expr:' + k, title: EXPR_LABEL[k], ex: 'expr_' + k, what: ({ neseli: 'Kocaman gülümseme, gözler mutluluktan kısılmış.', saskin: 'Gözler kocaman, kaşlar havada, ağız küçük bir “o”.',
          kizgin: 'Kaşlar çatık, ağız aşağı kıvrık.', uzgun: 'İç kaşlar kalkık, ağız aşağı dönük, gözler nemli.', utangac: 'Yanaklar kızarık, bakış biraz yana kaçmış, minik gülümseme.',
          supheci: 'Tek kaş kalkık, dudaklar yamuk.', sikkin: 'Göz kapakları yarı düşük, ağız gevşek.', endiseli: 'İç kaşlar kalkık, gözler açık, ağız gergin.' })[k], crit: EXPR_CRIT })) },
  ];
  const ALL = GROUPS.flatMap((g) => g.slots);

  // ------------------------------------------------------------ durum
  let st = null;
  function fresh() { st = { slots: {}, custom: [], actions: [], edit: null, removed: new Set() }; }
  fresh();

  // ------------------------------------------------------------ görsel kontrolü
  const CMP = 96;
  async function analyze(file) {
    const bmp = await createImageBitmap(file);
    const W = bmp.width, H = bmp.height;
    const c = new OffscreenCanvas(CMP, CMP), g = c.getContext('2d', { willReadFrequently: true });
    g.drawImage(bmp, 0, 0, CMP, CMP);
    const small = g.getImageData(0, 0, CMP, CMP).data;
    const s2 = Math.min(1, 256 / Math.max(W, H)), cw = Math.max(8, Math.round(W * s2)), chh = Math.max(8, Math.round(H * s2));
    const c2 = new OffscreenCanvas(cw, chh), g2 = c2.getContext('2d', { willReadFrequently: true });
    g2.drawImage(bmp, 0, 0, cw, chh);
    const d = g2.getImageData(0, 0, cw, chh).data;
    bmp.close && bmp.close();
    const px = (x, y) => { const i = (y * cw + x) * 4; return [d[i], d[i + 1], d[i + 2], d[i + 3]]; };
    const corners = [px(1, 1), px(cw - 2, 1), px(1, chh - 2), px(cw - 2, chh - 2)];
    const transparent = corners.every((p) => p[3] < 20);
    const spread = (k) => Math.max(...corners.map((p) => p[k])) - Math.min(...corners.map((p) => p[k]));
    const flat = !transparent && corners.every((p) => p[3] > 235) && spread(0) < 22 && spread(1) < 22 && spread(2) < 22;
    // görünür alanın kutusu (asıl piksel cinsinden)
    let x0 = cw, y0 = chh, x1 = -1, y1 = -1;
    for (let y = 0; y < chh; y++) for (let x = 0; x < cw; x++) if (d[(y * cw + x) * 4 + 3] > 40) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
    const box = x1 < 0 || !transparent ? { x: 0, y: 0, w: W, h: H } : { x: x0 / s2, y: y0 / s2, w: (x1 - x0 + 1) / s2, h: (y1 - y0 + 1) / s2 };
    let edge = false;
    if (transparent) {
      for (let x = 0; x < cw && !edge; x++) if (px(x, 0)[3] > 60) edge = true;
      for (let y = 0; y < chh && !edge; y++) if (px(0, y)[3] > 60 || px(cw - 1, y)[3] > 60) edge = true;
    }
    return { W, H, small, transparent, flat, edge, box };
  }
  function compare(a, b) {
    let diff = 0, n = 0;
    for (let i = 0; i < a.length; i += 4) {
      if (a[i + 3] < 30 && b[i + 3] < 30) continue;
      n++;
      const da = Math.abs(a[i + 3] - b[i + 3]);
      const dc = Math.abs(a[i] - b[i]) + Math.abs(a[i + 1] - b[i + 1]) + Math.abs(a[i + 2] - b[i + 2]);
      if (da > 90 || dc > 110) diff++;
    }
    return n ? diff / n : 1;
  }
  function verdict(role, info) {
    const m = [];
    if (info.transparent) m.push(['ok', 'Şeffaf arka plan']);
    else if (info.flat) m.push(['wn', 'Düz renk arka plan, otomatik silinecek']);
    else m.push(['er', 'Arka plan karışık görünüyor. Şeffaf PNG ile sonuç çok daha temiz olur.']);
    if (Math.min(info.W, info.H) < 512) m.push(['wn', 'Küçük görsel (' + info.W + ' × ' + info.H + '). En az 512 px önerilir.']);
    else m.push(['ok', info.W + ' × ' + info.H + ' px']);
    if (role === 'rest' && info.edge) m.push(['wn', 'Karakter kenara değiyor. Etrafında biraz boşluk bırakırsan hareketler kesilmez.']);
    const rest = st.slots.rest && st.slots.rest.info;
    if (rest && role !== 'rest' && !role.startsWith('action')) {
      const ra = rest.W / rest.H, a = info.W / info.H;
      if (Math.abs(ra - a) / ra > 0.03) m.push(['wn', 'Oranı düz pozdan farklı (' + rest.W + ' × ' + rest.H + ' olmalı). Hizalamaya çalışılır ama aynı ölçü en iyisi.']);
      else if (rest.W !== info.W) m.push(['wn', 'Boyutu düz pozdan farklı, ölçeklenecek.']);
      const df = compare(rest.small, info.small);
      if (df > 0.42) m.push(['wn', 'Düz pozdan çok farklı görünüyor. Aynı poz ve aynı kadraj mı?']);
      else if (df < 0.002) m.push(['wn', 'Düz pozla neredeyse aynı, bir değişiklik göremedim.']);
    }
    const level = m.some((x) => x[0] === 'er') ? 'er' : m.some((x) => x[0] === 'wn') ? 'wn' : 'ok';
    return { level, msgs: m };
  }
  // Önizleme küçük resmi: yüz kutularında düz pozun yüz bölgesi, diğerlerinde tüm karakter
  function cropFor(role) {
    const r = st.slots.rest && st.slots.rest.info; if (!r) return null;
    const b = r.box;
    if (role === 'rest' || role === 'body') { const p = Math.max(b.w, b.h) * 0.04; return { x: b.x - p, y: b.y - p, w: b.w + 2 * p, h: b.h + 2 * p }; }
    const size = b.w * 0.77; return { x: b.x + b.w / 2 - size / 2, y: b.y + b.h * 0.28, w: size, h: size };
  }
  // srcs: tek dosya ya da üst üste çizilecek dosya/adres listesi (düzenlemede gövde + yama)
  async function makeThumb(srcs, crop) {
    const list = Array.isArray(srcs) ? srcs : [srcs];
    try {
      const c = new OffscreenCanvas(240, 240), g = c.getContext('2d');
      for (const src of list) {
        const blob = typeof src === 'string' ? await (await fetch(src, { cache: 'no-cache' })).blob() : src;
        const bmp = await createImageBitmap(blob);
        const R = st.slots.rest && st.slots.rest.info;
        const cr = crop && R ? { x: crop.x * bmp.width / R.W, y: crop.y * bmp.height / R.H, w: crop.w * bmp.width / R.W, h: crop.h * bmp.height / R.H } : { x: 0, y: 0, w: bmp.width, h: bmp.height };
        const k = Math.min(240 / cr.w, 240 / cr.h), dw = cr.w * k, dh = cr.h * k;
        g.drawImage(bmp, cr.x, cr.y, cr.w, cr.h, (240 - dw) / 2, (240 - dh) / 2, dw, dh);
        bmp.close && bmp.close();
      }
      return URL.createObjectURL(await c.convertToBlob({ type: 'image/png' }));
    } catch (e) { return typeof list[0] === 'string' ? list[0] : URL.createObjectURL(list[0]); }
  }
  async function refreshThumb(role, v) {
    if (v.thumb) URL.revokeObjectURL(v.thumb);
    v.thumb = await makeThumb(v.file || v.srcs, cropFor(role));
  }
  async function putFile(role, file, label) {
    if (!file || !/^image\//.test(file.type)) { toast('Bu bir görsel dosyası değil', true); return; }
    let info;
    try { info = await analyze(file); } catch (e) { toast('Görsel açılamadı: ' + file.name, true); return; }
    if (role === 'rest' && st.edit) { toast('Düzenlerken düz poz değiştirilemez', true); return; }
    const old = st.slots[role]; if (old && old.url) URL.revokeObjectURL(old.url);
    st.slots[role] = { file, url: URL.createObjectURL(file), info, label: label || (old && old.label) };
    if (role === 'rest') {
      for (const k of Object.keys(st.slots)) { st.slots[k].v = verdict(k, st.slots[k].info); await refreshThumb(k, st.slots[k]); }
      for (const a of st.actions) for (const f of a.frames) await refreshThumb('body', f);
    } else { st.slots[role].v = verdict(role, info); await refreshThumb(role, st.slots[role]); }
    if (role === 'rest' && !$('wzName').value.trim()) {
      const n = file.name.replace(/\.[a-z0-9]+$/i, '').replace(/[_-]+/g, ' ').replace(/dinlenme|rest|duz|düz|poz|base|idle|\d+/gi, '').trim();
      if (n) $('wzName').value = n.charAt(0).toLocaleUpperCase('tr') + n.slice(1);
    }
    renderSlots();
  }

  // ------------------------------------------------------------ kutuları çiz
  const fileInput = Object.assign(document.createElement('input'), { id: 'slotFile', type: 'file', accept: 'image/png,image/webp,image/jpeg', hidden: true });
  document.body.append(fileInput);
  let pickFor = null;
  fileInput.onchange = () => { const f = fileInput.files[0]; fileInput.value = ''; if (f && pickFor) pickFor(f); };
  const pick = (fn, multiple) => { pickFor = fn; fileInput.multiple = !!multiple; fileInput.click(); };

  function dropTarget(el, onFiles) {
    el.addEventListener('dragover', (e) => { e.preventDefault(); e.stopPropagation(); el.classList.add('hover'); });
    el.addEventListener('dragleave', () => el.classList.remove('hover'));
    el.addEventListener('drop', (e) => {
      e.preventDefault(); e.stopPropagation(); el.classList.remove('hover');
      window.dispatchEvent(new Event('mimic-drop-done'));
      const fl = [...(e.dataTransfer && e.dataTransfer.files || [])].filter((f) => /^image\//.test(f.type));
      if (fl.length) onFiles(fl); else toast('Buraya bir görsel dosyası bırak', true);
    });
  }

  function slotCard(def, filled, opts) {
    opts = opts || {};
    const el = document.createElement('div');
    const lv = filled ? (filled.existing ? 'ok' : filled.v.level) : '';
    const locked = st.edit && def.role === 'rest';
    el.className = 'slot' + (filled ? ' filled ' + (lv === 'ok' ? 'good' : 'warn') : '');
    const pics = document.createElement('div'); pics.className = 'slot-pics';
    const f1 = document.createElement('figure');
    if (def.ex) { const i = document.createElement('img'); i.src = ex(def.ex); i.alt = 'Örnek: ' + def.title; i.loading = 'lazy'; f1.append(i, Object.assign(document.createElement('figcaption'), { textContent: 'Örnek' })); }
    else f1.append(Object.assign(document.createElement('div'), { className: 'ph', style: 'cursor:default;border-style:solid', textContent: 'Kendi mimiğin' }));
    const f2 = document.createElement('figure');
    if (filled) {
      const i = document.createElement('img'); i.src = filled.thumb || filled.url || ''; i.alt = 'Senin görselin';
      f2.append(i, Object.assign(document.createElement('figcaption'), { textContent: filled.existing ? 'Şu anki' : 'Seninki' }));
      if (!locked) { i.style.cursor = 'pointer'; i.onclick = () => pick((f) => putFile(def.role, f, filled.label)); }
    } else {
      const ph = document.createElement('button'); ph.type = 'button'; ph.className = 'ph';
      ph.innerHTML = '<b>+</b>Görseli sürükle<br>ya da tıkla';
      ph.style.boxShadow = 'none';
      ph.onclick = () => pick((f) => putFile(def.role, f, opts.label && opts.label()));
      f2.append(ph);
    }
    pics.append(f1, f2);
    const body = document.createElement('div'); body.className = 'slot-body';
    if (opts.titleEl) body.append(opts.titleEl); else body.append(Object.assign(document.createElement('b'), { textContent: def.title }));
    if (def.what) body.append(Object.assign(document.createElement('p'), { textContent: def.what }));
    if (def.crit) body.append(Object.assign(document.createElement('small'), { className: 'crit', textContent: def.crit }));
    if (filled && filled.existing) {
      const sv = document.createElement('div'); sv.className = 'slot-state';
      sv.append(Object.assign(document.createElement('span'), { className: 'ok', textContent: locked ? '✓ Karakterin temeli' : '✓ Karakterde var' }));
      if (locked) sv.append(Object.assign(document.createElement('div'), { textContent: 'Diğer parçalar buna göre hizalandığı için düzenlerken değiştirilemez.', style: 'font-weight:600;font-size:12px;color:var(--muted)' }));
      body.append(sv);
      if (!locked) {
        const acts = document.createElement('div'); acts.className = 'slot-acts';
        const ch = document.createElement('button'); ch.className = 'link'; ch.textContent = 'Değiştir'; ch.onclick = () => pick((f) => putFile(def.role, f, filled.label));
        const rm = document.createElement('button'); rm.className = 'link del'; rm.textContent = 'Kaldır';
        rm.onclick = () => { st.removed.add(def.role); delete st.slots[def.role]; if (opts.onRemove) opts.onRemove(); renderSlots(); };
        acts.append(ch, rm); body.append(acts);
      }
    } else if (filled) {
      const sv = document.createElement('div'); sv.className = 'slot-state';
      const head = filled.v.level === 'ok' ? ['ok', '✓ Uygun görünüyor'] : filled.v.level === 'wn' ? ['wn', '! Kullanılabilir, şunlara dikkat:'] : ['er', '! Sorun olabilir:'];
      sv.append(Object.assign(document.createElement('span'), { className: head[0], textContent: head[1] }));
      for (const [lv, t] of filled.v.msgs) if (lv !== 'ok' || filled.v.level === 'ok') {
        const d = document.createElement('div'); d.className = lv === 'ok' ? '' : lv; d.style.fontWeight = '600'; d.style.fontSize = '12px';
        d.textContent = (lv === 'ok' ? '' : '• ') + t; if (lv === 'ok') d.style.color = 'var(--muted)'; sv.append(d);
      }
      body.append(sv);
      const acts = document.createElement('div'); acts.className = 'slot-acts';
      const ch = document.createElement('button'); ch.className = 'link'; ch.textContent = 'Değiştir'; ch.onclick = () => pick((f) => putFile(def.role, f, filled.label));
      const rm = document.createElement('button'); rm.className = 'link del'; rm.textContent = 'Kaldır';
      rm.onclick = () => { URL.revokeObjectURL(filled.url); if (filled.thumb) URL.revokeObjectURL(filled.thumb); delete st.slots[def.role]; if (opts.onRemove) opts.onRemove(); renderSlots(); };
      acts.append(ch, rm); body.append(acts);
    } else if (opts.onRemove) {
      const acts = document.createElement('div'); acts.className = 'slot-acts';
      const rm = document.createElement('button'); rm.className = 'link del'; rm.textContent = 'Kutuyu kaldır'; rm.onclick = () => { opts.onRemove(); renderSlots(); };
      acts.append(rm); body.append(acts);
    }
    el.append(pics, body);
    if (!locked) dropTarget(el, (fl) => putFile(def.role, fl[0], (filled && filled.label) || (opts.label && opts.label())));
    return el;
  }

  function renderSlots() {
    const box = $('slotGroups'); box.innerHTML = '';
    for (const g of GROUPS) {
      const sec = document.createElement('section'); sec.className = 'sgroup';
      const filledN = g.slots.filter((s) => st.slots[s.role]).length + (g.custom ? st.custom.filter((c) => st.slots['expr:' + c.id]).length : 0);
      const total = g.slots.length + (g.custom ? st.custom.length : 0);
      const head = document.createElement('div'); head.className = 'sgroup-head';
      head.append(Object.assign(document.createElement('h3'), { textContent: g.title }),
        Object.assign(document.createElement('span'), { className: 'tag' + (g.id === 'need' ? '' : ' opt'), textContent: g.tag }),
        Object.assign(document.createElement('span'), { className: 'count', textContent: filledN + ' / ' + total + ' eklendi' }));
      sec.append(head, Object.assign(document.createElement('p'), { textContent: g.desc }));
      const grid = document.createElement('div'); grid.className = 'slots' + (g.big ? ' big' : '');
      for (const def of g.slots) grid.append(slotCard(def, st.slots[def.role]));
      if (g.custom) {
        for (const c of st.custom) {
          const role = 'expr:' + c.id;
          const inp = document.createElement('input'); inp.className = 'txt label-in'; inp.value = c.label; inp.maxLength = 24; inp.placeholder = 'Mimiğin adı';
          inp.setAttribute('aria-label', 'Mimiğin adı');
          inp.onchange = () => { c.label = inp.value.trim() || c.label; inp.value = c.label; if (st.slots[role]) st.slots[role].label = c.label; renderSummary(); };
          grid.append(slotCard({ role, title: c.label, what: 'Kendi eklediğin mimik.', crit: EXPR_CRIT }, st.slots[role], {
            titleEl: inp, label: () => c.label, onRemove: () => { st.custom = st.custom.filter((x) => x !== c); if (c.existing) st.removed.add(role); delete st.slots[role]; } }));
        }
        const add = document.createElement('button'); add.type = 'button'; add.className = 'newtile'; add.style.minHeight = '220px';
        add.innerHTML = '<b>+</b>Kendi mimiğini ekle';
        add.onclick = () => { const n = st.custom.length + 1; st.custom.push({ id: 'ozel' + Date.now().toString(36), label: 'Özel mimik ' + n }); renderSlots(); };
        grid.append(add);
      }
      sec.append(grid); box.append(sec);
    }
    box.append(renderActions());
    renderSummary();
  }

  // ------------------------------------------------------------ aksiyonlar
  function renderActions() {
    const sec = document.createElement('section'); sec.className = 'sgroup';
    const head = document.createElement('div'); head.className = 'sgroup-head';
    head.append(Object.assign(document.createElement('h3'), { textContent: 'Aksiyonlar' }),
      Object.assign(document.createElement('span'), { className: 'tag opt', textContent: 'İsteğe bağlı' }),
      Object.assign(document.createElement('span'), { className: 'count', textContent: st.actions.length + ' aksiyon' }));
    sec.append(head, Object.assign(document.createElement('p'), { textContent:
      'Birkaç karelik kısa hareketler: el sallamak, gözlüğü düzeltmek gibi. Kareler soldan sağa oynar. Kollar ve gövde değişebilir ama karakter aynı yerde ve aynı boyutta durmalı. Her karenin kaç milisaniye görüneceğini altından ayarlayabilirsin.' }));
    for (const a of st.actions) {
      const box = document.createElement('div'); box.className = 'actbox';
      const top = document.createElement('div'); top.className = 'row gap';
      const nm = document.createElement('input'); nm.className = 'txt'; nm.value = a.name; nm.maxLength = 30; nm.setAttribute('aria-label', 'Aksiyonun adı');
      nm.onchange = () => { a.name = nm.value.trim() || a.name; nm.value = a.name; renderSummary(); };
      const rm = document.createElement('button'); rm.className = 'link del'; rm.textContent = 'Aksiyonu kaldır';
      rm.onclick = () => { a.frames.forEach((f) => f.url && URL.revokeObjectURL(f.url)); st.actions = st.actions.filter((x) => x !== a); renderSlots(); };
      top.append(nm, Object.assign(document.createElement('span'), { className: 'grow' }), rm);
      const fr = document.createElement('div'); fr.className = 'frames';
      a.frames.forEach((f, i) => {
        const d = document.createElement('div'); d.className = 'frame';
        const im = document.createElement('img'); im.src = f.thumb || f.url; im.alt = (i + 1) + '. kare';
        const dur = document.createElement('input'); dur.type = 'number'; dur.className = 'num'; dur.min = 40; dur.max = 3000; dur.step = 10; dur.value = f.dur;
        dur.setAttribute('aria-label', (i + 1) + '. kare süresi (ms)');
        dur.onchange = () => { f.dur = Math.max(40, Math.min(3000, +dur.value || 150)); dur.value = f.dur; renderSummary(); };
        const mv = document.createElement('div'); mv.className = 'row gap center';
        const left = document.createElement('button'); left.className = 'link x'; left.textContent = '‹'; left.title = 'Sola al'; left.disabled = i === 0;
        left.onclick = () => { a.frames.splice(i - 1, 0, a.frames.splice(i, 1)[0]); renderSlots(); };
        const x = document.createElement('button'); x.className = 'link del x'; x.textContent = 'Sil'; x.onclick = () => { if (f.url) URL.revokeObjectURL(f.url); a.frames.splice(i, 1); renderSlots(); };
        mv.append(left, x);
        d.append(im, dur, Object.assign(document.createElement('small'), { textContent: (i + 1) + '. kare, ms' }), mv);
        fr.append(d);
      });
      const add = document.createElement('div'); add.className = 'frame add'; add.tabIndex = 0; add.innerHTML = '<b style="font-size:24px;color:var(--pink-d)">+</b>Kare ekle';
      const addFiles = async (files) => {
        files.sort((p, q) => p.name.localeCompare(q.name, 'tr', { numeric: true }));
        for (const f of files) { const fr2 = { file: f, url: URL.createObjectURL(f), dur: 150 }; await refreshThumb('body', fr2); a.frames.push(fr2); }
        renderSlots();
      };
      add.onclick = () => { pickFor = null; fileInput.multiple = true; fileInput.onchange = () => { const fl = [...fileInput.files]; fileInput.value = ''; fileInput.onchange = defaultChange; addFiles(fl); }; fileInput.click(); };
      fr.append(add);
      dropTarget(box, addFiles);
      box.append(top, fr);
      sec.append(box);
    }
    const nb = document.createElement('button'); nb.className = 'ghost'; nb.textContent = 'Aksiyon ekle'; nb.style.marginTop = '12px';
    nb.onclick = () => { st.actions.push({ id: 'aksiyon' + Date.now().toString(36), name: 'Aksiyon ' + (st.actions.length + 1), frames: [] }); renderSlots(); };
    sec.append(nb);
    return sec;
  }
  const defaultChange = fileInput.onchange;

  function renderSummary() {
    if (st.edit) {
      const ch = changes();
      $('slotSummary').textContent = ch.count ? ch.count + ' değişiklik kaydedilmeyi bekliyor.' : 'Henüz değişiklik yok. Boş kutulara ekle ya da dolu olanları değiştir.';
      $('wzGo').disabled = !ch.count;
      return;
    }
    const need = GROUPS[0].slots, missing = need.filter((s) => !st.slots[s.role]);
    const extra = Object.keys(st.slots).filter((r) => !need.some((s) => s.role === r)).length + st.actions.reduce((n, a) => n + a.frames.length, 0);
    const chip = $('slotSummary'); chip.innerHTML = '';
    if (missing.length) chip.append(Object.assign(document.createElement('span'), { className: 'need', textContent: 'Eksik: ' + missing.map((s) => s.title).join(', ') + '. ' }));
    else chip.append('Zorunlu görseller tamam. ');
    chip.append(extra ? extra + ' isteğe bağlı görsel eklendi.' : 'İstersen aşağıdan daha fazlasını ekle.');
    $('wzGo').disabled = missing.length > 0;
  }

  // ------------------------------------------------------------ aç / kapat / mod
  const STEPS = ['wzSlots', 'wz1', 'wz2', 'wz3', 'wz4'];
  function step(id) { for (const s of STEPS) $(s).hidden = s !== id; }
  function setMode(edit) {
    $('wizard').querySelector('.head h2').textContent = edit ? edit.cfg.name + ' düzenleniyor' : 'Yeni karakter';
    $('wizard').querySelector('.head .lead').textContent = edit
      ? 'Karakterde olan parçalar kutularda dolu. Boş kutulara ekle, dolu olanları değiştir ya da kaldır. Kaydedince sadece değişen parçalar işlenir.'
      : 'Her kutu tek bir görsel istiyor. Görseli kutunun üstüne sürükle ya da kutuya tıklayıp dosya seç.';
    $('wzGo').textContent = edit ? 'Değişiklikleri kaydet' : 'Karakteri oluştur';
    $('wzHair').closest('label').hidden = !!edit;
    $('wzPackMode').closest('p').hidden = !!edit;
  }
  function open() {
    if (window.__showTab) window.__showTab('karakter', true);
    if (st.edit) { fresh(); $('wzName').value = ''; }
    setMode(null);
    $('wizard').hidden = false; step('wzSlots'); renderSlots();
    $('wizard').scrollIntoView({ behavior: 'smooth', block: 'start' });
  }
  $('wzClose').onclick = () => { $('wizard').hidden = true; };
  $('wzPackMode').onclick = () => step('wz1');
  $('wzSlotMode').onclick = () => { step('wzSlots'); renderSlots(); };
  $('wzAnother').onclick = () => { fresh(); $('wzName').value = ''; setMode(null); step('wzSlots'); renderSlots(); };
  window.__wizard = { open, edit: openEdit, fromDataTransfer, load: loadPack, slotsOpen: () => !$('wizard').hidden && !$('wzSlots').hidden, get state() { return st; }, cropFor: (r) => cropFor(r) };

  $('wzGo').onclick = () => {
    if (st.edit) { saveEdit(); return; }
    const rest = st.slots.rest; if (!rest) return;
    const items = [];
    for (const [role, v] of Object.entries(st.slots)) if (role !== 'rest') items.push({ file: v.file, role, name: v.file.name, label: v.label });
    for (const a of st.actions) {
      if (!a.frames.length) continue;
      const id = slug(a.name) || a.id;
      a.frames.forEach((f, i) => items.push({ file: f.file, role: 'action:' + id, action: id, actionName: a.name, order: i + 1, dur: f.dur, name: f.file.name }));
    }
    build($('wzName').value.trim() || 'Yeni karakter', rest.file, items, $('wzHair').checked, () => step('wzSlots'));
  };
  const TRM = { 'ı': 'i', 'İ': 'i', 'ğ': 'g', 'Ğ': 'g', 'ü': 'u', 'Ü': 'u', 'ş': 's', 'Ş': 's', 'ö': 'o', 'Ö': 'o', 'ç': 'c', 'Ç': 'c' };
  const slug = (s) => String(s).replace(/[ıİğĞüÜşŞöÖçÇ]/g, (c) => TRM[c]).toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 24);

  // ------------------------------------------------------------ mevcut karakteri düzenleme
  const EYE_KEYS = ['half', 'squint', 'closed', 'wink'];
  const KNOWN_EXPR = new Set(GROUPS.find((g) => g.id === 'expr').slots.map((x) => x.role));
  $('wzName').addEventListener('input', () => { if (st.edit) renderSummary(); });
  const actSnap = () => JSON.stringify(st.actions.map((a) => [a.id, a.name, a.frames.map((f) => [f.existing || 'yeni', f.dur])]));
  function changes() {
    const E = st.edit; let count = 0;
    count += Object.values(st.slots).filter((v) => v.file).length + st.removed.size;
    if (actSnap() !== E.actSnap) count++;
    if (($('wzName').value.trim() || E.cfg.name) !== E.cfg.name) count++;
    for (const c of st.custom) if (c.existing && c.label !== c.orig) count++;
    return { count };
  }
  async function openEdit(id) {
    const base = '/characters/' + encodeURIComponent(id) + '/';
    const url = (f) => base + String(f).split('/').map(encodeURIComponent).join('/');
    let cfg;
    try { cfg = await (await fetch(base + 'character.json', { cache: 'no-cache' })).json(); } catch (e) { toast('Karakter açılamadı', true); return; }
    if (cfg.format === 'frames') { toast('Bu karakter tam kare biçiminde, kutularla düzenlenemiyor', true); return; }
    const bodyL = (cfg.layers || []).find((l) => (l.type || 'image') === 'image');
    if (!bodyL) { toast('Karakterin gövde görseli bulunamadı', true); return; }
    toast('Karakter açılıyor…');
    fresh();
    let bodyBlob, info;
    try { bodyBlob = await (await fetch(url(bodyL.file), { cache: 'no-cache' })).blob(); info = await analyze(bodyBlob); }
    catch (e) { toast('Gövde görseli okunamadı', true); return; }
    st.edit = { id, cfg: JSON.parse(JSON.stringify(cfg)), bodyBlob, url, bodyUrl: url(bodyL.file) };
    const ok = { level: 'ok', msgs: [] };
    st.slots.rest = { existing: true, info, srcs: [url(bodyL.file)], v: ok };
    const put = (role, files, label) => { files = files.filter(Boolean); if (files.length) st.slots[role] = { existing: true, srcs: [url(bodyL.file)].concat(files.map(url)), v: ok, label }; };
    const eyes = (cfg.layers || []).find((l) => l.type === 'eyes');
    if (eyes) { const S = Object.assign({}, eyes.states || {}); for (const k of ['half', 'closed']) if (eyes[k] && !S[k]) S[k] = eyes[k]; for (const k of EYE_KEYS) if (S[k]) put('eye:' + k, [S[k]]); }
    const mouth = (cfg.layers || []).find((l) => l.type === 'mouth');
    if (mouth && mouth.visemes) for (const [k, f] of Object.entries(mouth.visemes)) put('mouth:' + k, [f]);
    for (const [k, E] of Object.entries(cfg.expressions || {})) {
      const role = 'expr:' + k;
      if (!KNOWN_EXPR.has(role)) st.custom.push({ id: k, label: E.name || k, orig: E.name || k, existing: true });
      put(role, [E.face, E.mouth], E.name || k);
    }
    for (const [k, A] of Object.entries(cfg.actions || {})) {
      st.actions.push({ id: k, existing: true, name: A.name || k, frames: (A.frames || []).map((f) => {
        const file = Array.isArray(f) ? f[0] : f.file;
        return { existing: file, dur: +(Array.isArray(f) ? f[1] : f.duration) || 150, srcs: [url(file)] };
      }) });
    }
    for (const [role, v] of Object.entries(st.slots)) await refreshThumb(role, v);
    for (const a of st.actions) for (const f of a.frames) await refreshThumb('body', f);
    st.edit.actSnap = actSnap();
    $('wzName').value = cfg.name || id;
    setMode(st.edit);
    if (window.__showTab) window.__showTab('karakter', true);
    $('wizard').hidden = false; step('wzSlots'); renderSlots();
    $('wizard').scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  // mevcut göz ve ağız yamalarının kapladığı alan: yeni karelerden bölge bulunamazsa importer bunu kullanır
  async function computeHint(cfg, E) {
    const union = async (files) => {
      let b = null;
      for (const f of files) {
        try {
          const bmp = await createImageBitmap(await (await fetch(E.url(f), { cache: 'no-cache' })).blob());
          const k = 0.25, w = Math.max(1, Math.round(bmp.width * k)), h = Math.max(1, Math.round(bmp.height * k));
          const c = new OffscreenCanvas(w, h), g = c.getContext('2d', { willReadFrequently: true }); g.drawImage(bmp, 0, 0, w, h);
          const d = g.getImageData(0, 0, w, h).data;
          let x0 = w, y0 = h, x1 = -1, y1 = -1;
          for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (d[(y * w + x) * 4 + 3] > 30) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
          if (x1 >= 0) {
            const r = { x: x0 / k, y: y0 / k, w: (x1 - x0 + 1) / k, h: (y1 - y0 + 1) / k };
            b = !b ? r : (() => { const X0 = Math.min(b.x, r.x), Y0 = Math.min(b.y, r.y); return { x: X0, y: Y0, w: Math.max(b.x + b.w, r.x + r.w) - X0, h: Math.max(b.y + b.h, r.y + r.h) - Y0 }; })();
          }
          bmp.close && bmp.close();
        } catch (e) {}
      }
      return b;
    };
    const eyes = (cfg.layers || []).find((l) => l.type === 'eyes'), mouth = (cfg.layers || []).find((l) => l.type === 'mouth');
    return {
      eye: eyes ? await union(Object.values(eyes.states || {}).filter((f) => typeof f === 'string')) : null,
      mouth: mouth && mouth.visemes ? await union(Object.values(mouth.visemes)) : null,
    };
  }

  async function saveEdit() {
    const E = st.edit, old = E.cfg, cfg = JSON.parse(JSON.stringify(old));
    cfg.name = $('wzName').value.trim() || old.name;
    const items = [];
    for (const [role, v] of Object.entries(st.slots)) if (v.file && role !== 'rest') items.push({ file: v.file, role, name: v.file.name, label: v.label });
    const tag = 'y' + Date.now().toString(36);
    const plan = st.actions.map((a, ai) => {
      const tmp = tag + ai; let n = 0;
      for (const f of a.frames) if (f.file) items.push({ file: f.file, role: 'action:' + tmp, action: tmp, actionName: a.name, order: ++n, dur: f.dur, name: f.file.name });
      return tmp;
    });
    step('wz3');
    const bi = $('wzBakeImg'); bi.src = E.bodyUrl;
    setBar(2, items.length ? 'İşleme motoru yükleniyor…' : 'Kaydediliyor…');
    try {
      await fetch('/api/chars/' + encodeURIComponent(E.id) + '/edit-cancel', { method: 'POST' });
      let res = null;
      if (items.length) {
        const hint = await computeHint(old, E);
        res = await runWorker({ name: cfg.name, hair: false, rest: E.bodyBlob, items, hint });
        setBar(97, 'Parçalar kaydediliyor…');
        for (const [fname, blob] of Object.entries(res.files)) {
          if (/^(body|thumb)\.png$|^debug/.test(fname)) continue;
          const u = await fetch('/api/chars/' + encodeURIComponent(E.id) + '/edit/' + encodeURIComponent(fname), { method: 'PUT', body: blob });
          if (!u.ok) throw new Error('Yükleme hatası: ' + fname);
        }
      }
      const rc = (res && res.cfg) || { layers: [] };
      const newL = (t) => (rc.layers || []).find((l) => l.type === t);
      const layers = cfg.layers = cfg.layers || [];
      const layer = (t) => layers.find((l) => l.type === t);
      const touched = (p) => [...st.removed].some((r) => r.startsWith(p)) || Object.entries(st.slots).some(([r, v]) => v.file && r.startsWith(p));
      // gözler
      if (touched('eye:')) {
        let L = layer('eyes');
        if (!L) { L = { type: 'eyes', states: {} }; const mi = layers.findIndex((l) => l.type === 'mouth'); mi >= 0 ? layers.splice(mi, 0, L) : layers.push(L); }
        L.states = Object.assign({}, L.states || {});
        for (const k of ['half', 'closed']) if (L[k]) { if (!L.states[k]) L.states[k] = L[k]; delete L[k]; }
        const NE = newL('eyes');
        for (const k of EYE_KEYS) {
          if (st.removed.has('eye:' + k)) delete L.states[k];
          if (NE && NE.states && NE.states[k]) L.states[k] = NE.states[k];
        }
        if (!Object.keys(L.states).length) layers.splice(layers.indexOf(L), 1);
        const seq = [['half', 70], ['squint', 60], ['closed', 80], ['squint', 60], ['half', 70]].filter((x) => L.states[x[0]]);
        const wink = old.blink && old.blink.wink;
        if (seq.length) cfg.blink = { sequence: seq }; else delete cfg.blink;
        if (L.states.wink) (cfg.blink = cfg.blink || {}).wink = wink || { state: 'wink', hold: 330 };
      }
      // ağız
      if (touched('mouth:')) {
        let L = layer('mouth');
        const vis = Object.assign({}, (L && L.visemes) || {});
        const NM = newL('mouth');
        for (const k of Object.keys(vis).concat(['A', 'E', 'I', 'O', 'U', 'MBP', 'FV', 'L'])) {
          if (st.removed.has('mouth:' + k)) delete vis[k];
          if (NM && NM.visemes && NM.visemes[k]) vis[k] = NM.visemes[k];
        }
        if (Object.keys(vis).length) {
          const v = (k) => (vis[k] ? [vis[k]] : []);
          const levels = [[], [].concat(v('I'), v('U')), [].concat(v('E'), v('L'), v('O')), [].concat(v('A'))].map((l, i) => (i > 0 && !l.length ? Object.values(vis).slice(0, 1) : l));
          if (!L) { L = { type: 'mouth' }; layers.push(L); }
          L.visemes = vis; L.levels = levels;
        } else if (L) layers.splice(layers.indexOf(L), 1);
      }
      // mimikler
      const ex = Object.assign({}, cfg.expressions || {});
      for (const r of st.removed) if (r.startsWith('expr:')) delete ex[r.slice(5)];
      for (const [k, e] of Object.entries(rc.expressions || {})) ex[k] = Object.assign({}, ex[k] || {}, e, { name: (st.slots['expr:' + k] && st.slots['expr:' + k].label) || e.name });
      for (const c of st.custom) if (ex[c.id]) ex[c.id].name = c.label;
      if (Object.keys(ex).length) cfg.expressions = ex; else delete cfg.expressions;
      // aksiyonlar
      const oldA = old.actions || {}, outA = {};
      st.actions.forEach((a, ai) => {
        const nf = (rc.actions && rc.actions[plan[ai]] && rc.actions[plan[ai]].frames) || [];
        let ni = 0;
        const frames = a.frames.map((f) => (f.existing ? [f.existing, f.dur] : nf[ni] ? [nf[ni++][0], f.dur] : null)).filter(Boolean);
        if (!frames.length) return;
        let id = a.existing ? a.id : (slug(a.name) || 'aksiyon');
        if (!a.existing) { const b0 = id; let n = 2; while (outA[id] || oldA[id]) id = b0 + '_' + n++; }
        outA[id] = Object.assign({ mode: 'play', crossfade: 80, face: false, idle: true }, a.existing ? oldA[a.id] : {}, { name: a.name, frames });
      });
      if (Object.keys(outA).length) cfg.actions = outA; else delete cfg.actions;
      cfg.edited = new Date().toISOString();
      // artık kullanılmayan dosyalar
      const refs = (c) => { const set = new Set(); JSON.stringify(c, (k, v) => { if (typeof v === 'string' && /\.(png|webp|jpe?g)$/i.test(v)) set.add(v); return v; }); return set; };
      const after = refs(cfg), remove = [...refs(old)].filter((f) => !after.has(f) && !f.includes('/'));
      setBar(99, 'Karakter güncelleniyor…');
      const r = await fetch('/api/chars/' + encodeURIComponent(E.id) + '/edit-apply', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ config: cfg, remove }) });
      if (!r.ok) throw new Error(await r.text());
      lastId = E.id;
      $('wzThumb').src = '/characters/' + encodeURIComponent(E.id) + '/' + (cfg.thumbnail || 'thumb.png') + '?' + Date.now();
      $('wzDoneTitle').textContent = cfg.name + ' güncellendi';
      const rep = res ? res.report : null;
      const lines = [];
      const added = Object.entries(st.slots).filter(([r2, v]) => v.file).map(([r2]) => r2);
      if (added.length) lines.push('<li class="ok">✓ ' + added.length + ' parça eklendi ya da değiştirildi</li>');
      if (st.removed.size) lines.push('<li class="ok">✓ ' + st.removed.size + ' parça kaldırıldı</li>');
      if (actSnap() !== E.actSnap) lines.push('<li class="ok">✓ Aksiyonlar güncellendi</li>');
      if (rep && rep.weak.length) lines.push('<li class="warn">! Şu karelerin hizası zayıf olabilir: ' + rep.weak.slice(0, 6).join(', ').replace(/[<>&]/g, '') + '</li>');
      lines.push('<li class="no">Önceki hâl characters\\.cop\\' + E.id + '_onceki klasöründe duruyor.</li>');
      $('wzReport').innerHTML = lines.join('');
      step('wz4');
      if (window.__settings && window.__settings.reloadChars) window.__settings.reloadChars();
    } catch (e) {
      setBar(100, 'Kaydedilemedi: ' + (e.message || e));
      toast('Kaydedilemedi: ' + (e.message || e), true);
      fetch('/api/chars/' + encodeURIComponent(E.id) + '/edit-cancel', { method: 'POST' }).catch(() => {});
      const b = document.createElement('button'); b.className = 'ghost'; b.textContent = 'Geri dön'; b.style.marginLeft = '10px'; b.onclick = () => step('wzSlots');
      $('wzStatus').append(b);
    }
  }

  // ------------------------------------------------------------ hazır paket modu
  let pack = null;
  $('wzBack').onclick = () => step('wz1');
  $('wzPickDir').onclick = () => $('wzDir').click();
  $('wzPickFiles').onclick = () => $('wzFiles').click();
  $('wzDir').onchange = () => { const fl = [...$('wzDir').files]; $('wzDir').value = ''; loadPack(fl.map((f) => ({ path: f.webkitRelativePath || f.name, file: f }))); };
  $('wzFiles').onchange = () => { const fl = [...$('wzFiles').files]; $('wzFiles').value = ''; loadPack(fl.map((f) => ({ path: f.name, file: f }))); };
  const drop = $('drop');
  drop.addEventListener('dragover', (e) => { e.preventDefault(); drop.classList.add('hover'); });
  drop.addEventListener('dragleave', () => drop.classList.remove('hover'));

  async function fromDataTransfer(dt) {
    const entries = [...dt.items].map((i) => i.webkitGetAsEntry && i.webkitGetAsEntry()).filter(Boolean);
    const out = [];
    const walk = (entry, path) => new Promise((res) => {
      if (entry.isFile) entry.file((f) => { out.push({ path: path + f.name, file: f }); res(); }, () => res());
      else if (entry.isDirectory) {
        const rd = entry.createReader(); const all = [];
        const more = () => rd.readEntries(async (es) => {
          if (!es.length) { for (const c of all) await walk(c, path + entry.name + '/'); res(); }
          else { all.push(...es); more(); }
        }, () => res());
        more();
      } else res();
    });
    if (entries.length) for (const e of entries) await walk(e, '');
    else for (const f of dt.files) out.push({ path: f.name, file: f });
    const imgs = out.filter((f) => /\.(png|webp|jpe?g)$/i.test(f.path));
    // tek görsel bırakıldıysa: kutu modunda düz poza koy
    if (imgs.length === 1 && !entries.some((e) => e.isDirectory)) {
      if ($('wizard').hidden) open();
      if (!st.slots.rest) { putFile('rest', imgs[0].file); toast('Düz poz kutusuna yerleştirildi'); }
      else toast('Görseli ilgili kutunun üstüne bırak', true);
      return;
    }
    $('wizard').hidden = false;
    loadPack(out);
  }

  async function loadPack(files) {
    if (!files.length) return;
    const r = await classify(files);
    if (!r.items.some((i) => i.role === 'rest')) {
      const cand = r.items.find((i) => /dinlen|rest|idle|temel|base/i.test(i.name)) || r.items[0];
      if (cand) cand.role = 'rest';
    }
    pack = r;
    $('wzName2').value = r.name;
    renderPack();
    step('wz2');
    $('wizard').scrollIntoView({ behavior: 'smooth', block: 'start' });
  }
  const ROLE_OPTIONS = () => {
    const base = ['rest', 'eye:half', 'eye:squint', 'eye:closed', 'eye:wink', 'mouth:A', 'mouth:E', 'mouth:I', 'mouth:O', 'mouth:U', 'mouth:MBP', 'mouth:FV', 'mouth:L',
      'sheet:eyes', 'sheet:mouth1', 'sheet:mouth2', 'sheet:expr1', 'sheet:expr2', 'sheet:action'];
    const exs = Object.keys(EXPR_LABEL).map((k) => 'expr:' + k);
    const acts = [...new Set(pack.items.filter((i) => i.role.startsWith('action:')).map((i) => i.role))];
    return base.concat(exs, acts, ['skip']);
  };
  function renderPack() {
    const box = $('wzItems'); box.innerHTML = '';
    const opts = ROLE_OPTIONS();
    const groups = [['Düz poz', (r) => r === 'rest'], ['Gözler', (r) => r.startsWith('eye:')], ['Ağız', (r) => r.startsWith('mouth:')],
      ['Mimikler', (r) => r.startsWith('expr:')], ['Aksiyonlar', (r) => r.startsWith('action:')], ['2×2 sayfalar', (r) => r.startsWith('sheet:')], ['Kullanılmayacak', (r) => r === 'skip']];
    for (const [title, test] of groups) {
      const list = pack.items.filter((i) => test(i.role));
      if (!list.length) continue;
      box.append(Object.assign(document.createElement('div'), { className: 'wgroup', textContent: title + ' (' + list.length + ')' }));
      const grid = document.createElement('div'); grid.className = 'wgrid'; box.append(grid);
      for (const it of list) {
        const c = document.createElement('div'); c.className = 'witem' + (it.role === 'skip' ? ' off' : '');
        const img = document.createElement('img'); img.loading = 'lazy';
        if (!it._url) it._url = URL.createObjectURL(it.file);
        img.src = it._url; img.title = it.path; img.alt = '';
        const sel = document.createElement('select'); sel.setAttribute('aria-label', 'Bu görsel ne');
        for (const r of opts) { const o = document.createElement('option'); o.value = r; o.textContent = roleLabel(r, pack.items.find((x) => x.role === r) || it); sel.append(o); }
        if (!opts.includes(it.role)) { const o = document.createElement('option'); o.value = it.role; o.textContent = roleLabel(it.role, it); sel.append(o); }
        sel.value = it.role;
        sel.onchange = () => {
          if (sel.value !== 'skip' && !sel.value.startsWith('action:')) for (const o of pack.items) if (o !== it && o.role === sel.value) o.role = 'skip';
          it.role = sel.value; renderPack();
        };
        const n = document.createElement('small'); n.textContent = it.name + (it.dur ? ', ' + it.dur + ' ms' : '');
        c.append(img, sel, n); grid.append(c);
      }
    }
    const cnt = (p) => pack.items.filter((i) => i.role.startsWith(p)).length;
    const sheets = cnt('sheet:');
    const acts = new Set(pack.items.filter((i) => i.role.startsWith('action:')).map((i) => i.role)).size;
    $('wzSummary').innerHTML = (cnt('rest') ? 'Düz poz bulundu. ' : '<b style="color:var(--coral)">Düz poz seçilmedi.</b> ') +
      cnt('eye:') + ' göz, ' + cnt('mouth:') + ' ağız, ' + cnt('expr:') + ' mimik, ' + acts + ' aksiyon' + (sheets ? ' ve ' + sheets + ' adet 2×2 sayfa' : '') +
      ' tanındı. Yanlış tanınan varsa altındaki listeden düzelt.';
    $('wzGo2').disabled = !cnt('rest');
  }
  $('wzGo2').onclick = () => {
    const rest = pack.items.find((i) => i.role === 'rest'); if (!rest) return;
    const items = pack.items.filter((i) => i.role !== 'rest' && i.role !== 'skip').map((i) => ({
      file: i.file, role: i.role, dur: i.dur, name: i.name, order: i.order, action: i.action, actionName: i.actionName }));
    build($('wzName2').value.trim() || 'Yeni karakter', rest.file, items, true, () => step('wz2'));
  };

  // ------------------------------------------------------------ oluşturma
  async function build(name, restFile, items, hair, back) {
    step('wz3');
    const bi = $('wzBakeImg'); if (bi.dataset.url) URL.revokeObjectURL(bi.dataset.url); bi.dataset.url = URL.createObjectURL(restFile); bi.src = bi.dataset.url;
    setBar(1, 'İşleme motoru yükleniyor…');
    $('wizard').scrollIntoView({ behavior: 'smooth', block: 'start' });
    const job = { name, hair, rest: restFile, items, debug: (() => { try { return localStorage.getItem('mimic.debug') === '1'; } catch (e) { return false; } })() };
    try {
      const res = await runWorker(job);
      setBar(97, 'Karakter kaydediliyor…');
      const r = await (await fetch('/api/chars/new', { method: 'POST', body: JSON.stringify({ name }) })).json();
      const files = Object.entries(res.files);
      let k = 0;
      for (const [fname, blob] of files) {
        const u = await fetch('/api/chars/' + r.id + '/file/' + encodeURIComponent(fname), { method: 'PUT', body: blob });
        if (!u.ok) throw new Error('Yükleme hatası: ' + fname);
        setBar(97 + 2 * (++k / files.length), 'Kaydediliyor: ' + fname);
      }
      const cj = new Blob([JSON.stringify(res.cfg, null, 2)], { type: 'application/json' });
      await fetch('/api/chars/' + r.id + '/file/character.json', { method: 'PUT', body: cj });
      const fin = await fetch('/api/chars/' + r.id + '/finish', { method: 'POST' });
      if (!fin.ok) throw new Error(await fin.text());
      showResult(r.id, res);
    } catch (e) {
      setBar(100, 'Oluşturulamadı: ' + (e.message || e));
      toast('Karakter oluşturulamadı: ' + (e.message || e), true);
      const b = document.createElement('button'); b.className = 'ghost'; b.textContent = 'Geri dön ve düzelt'; b.style.marginLeft = '10px'; b.onclick = back;
      $('wzStatus').append(b);
    }
  }
  function setBar(p, t) { $('wzBar').style.width = Math.max(1, Math.min(100, p)) + '%'; $('wzStatus').textContent = t; }
  function runWorker(job) {
    return new Promise((resolve, reject) => {
      if (!worker) worker = new Worker('/static/importer.js');
      worker.onmessage = (e) => {
        const m = e.data;
        if (m.type === 'progress') setBar(m.p * 0.96, m.text);
        else if (m.type === 'done') resolve(m);
        else if (m.type === 'error') { worker.terminate(); worker = null; reject(new Error(m.message)); }
      };
      worker.onerror = (e) => { worker && worker.terminate(); worker = null; reject(new Error(e.message || 'işlem hatası')); };
      worker.postMessage({ cmd: 'process', job });
    });
  }
  let lastId = null;
  function showResult(id, res) {
    lastId = id;
    const r = res.report;
    $('wzThumb').src = '/characters/' + encodeURIComponent(id) + '/thumb.png?' + Date.now();
    $('wzDoneTitle').textContent = res.cfg.name + ' hazır';
    const li = (ok, t) => '<li class="' + (ok ? 'ok' : 'no') + '">' + (ok ? '✓ ' : '– ') + t + '</li>';
    const esc = (t) => String(t).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
    $('wzReport').innerHTML = [
      li(r.eyes.length, r.eyes.length ? 'Göz kırpma, ' + r.eyes.length + ' kareyle' + (r.eyes.includes('wink') ? ', tek göz kırpma dahil' : '') : 'Göz kırpma karesi yok'),
      li(r.visemes.length, r.visemes.length ? 'Konuşma ağızları: ' + r.visemes.join(', ') : 'Ağız karesi yok, karakter konuşmaz'),
      li(r.expressions.length, r.expressions.length ? r.expressions.length + ' mimik' : 'Mimik yok'),
      li(r.actions.length, r.actions.length ? r.actions.length + ' aksiyon' : 'Aksiyon yok'),
      li(r.hair, r.hair ? 'Saç ayrıldı, sallanacak' : 'Saç ayrılamadı, sallanma kapalı'),
      r.weak.length ? '<li class="warn">! Şu karelerin hizası zayıf olabilir: ' + esc(r.weak.slice(0, 6).join(', ')) + (r.weak.length > 6 ? '…' : '') + '</li>' : '',
    ].join('');
    step('wz4');
    if (window.__settings && window.__settings.reloadChars) window.__settings.reloadChars();
  }
  $('wzUse').onclick = () => { if (lastId && window.__settings) window.__settings.select(lastId); $('wizard').hidden = true; toast('Karakter yayında'); };
})();
