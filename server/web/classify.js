/* mimic by buto — paket dosyalarını rollere ayırır (dosya/klasör adlarından) */
(function (global) {
  'use strict';
  const TR = { 'ı': 'i', 'İ': 'i', 'ğ': 'g', 'Ğ': 'g', 'ü': 'u', 'Ü': 'u', 'ş': 's', 'Ş': 's', 'ö': 'o', 'Ö': 'o', 'ç': 'c', 'Ç': 'c' };
  const norm = (s) => String(s).replace(/[ıİğĞüÜşŞöÖçÇ]/g, (c) => TR[c]).toLowerCase().replace(/\.[a-z0-9]+$/, '').replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '');
  const stripNum = (s) => s.replace(/^\d+_?/, '');
  const EXPR = {
    kizgin: 'kizgin', angry: 'kizgin', sinirli: 'kizgin', uzgun: 'uzgun', sad: 'uzgun', neseli: 'neseli', mutlu: 'neseli', happy: 'neseli', joy: 'neseli',
    saskin: 'saskin', surprised: 'saskin', shocked: 'saskin', utangac: 'utangac', shy: 'utangac', supheci: 'supheci', skeptic: 'supheci', skeptical: 'supheci',
    sikkin: 'sikkin', bored: 'sikkin', endiseli: 'endiseli', worried: 'endiseli', korkmus: 'korkmus', scared: 'korkmus', uykulu: 'uykulu', sleepy: 'uykulu',
  };
  const VIS = { a: 'A', e: 'E', o: 'O', o_oe: 'O', u: 'U', u_ue: 'U', m_b_p: 'MBP', mbp: 'MBP', m: 'MBP', f_v: 'FV', fv: 'FV', f: 'FV', l: 'L', i: 'I', i_ii: 'I', ii: 'I' };
  const ROLE_LABEL = {
    rest: 'Dinlenme (temel kare)', skip: 'Kullanma',
    'eye:half': 'Göz · yarı kapalı', 'eye:squint': 'Göz · kısılıyor', 'eye:closed': 'Göz · kapalı', 'eye:wink': 'Göz · tek göz kırpma',
    'mouth:A': 'Ağız · A', 'mouth:E': 'Ağız · E', 'mouth:I': 'Ağız · I/İ', 'mouth:O': 'Ağız · O/Ö', 'mouth:U': 'Ağız · U/Ü', 'mouth:MBP': 'Ağız · M/B/P', 'mouth:FV': 'Ağız · F/V', 'mouth:L': 'Ağız · L',
    'sheet:eyes': '2×2 sayfa · Gözler', 'sheet:mouth1': '2×2 sayfa · Ağız A/E/O/U', 'sheet:mouth2': '2×2 sayfa · Ağız M/F/L/I',
    'sheet:expr1': '2×2 sayfa · Mimikler 1', 'sheet:expr2': '2×2 sayfa · Mimikler 2', 'sheet:action': '2×2 sayfa · El hareketi',
  };
  const EXPR_LABEL = { kizgin: 'Kızgın', uzgun: 'Üzgün', neseli: 'Neşeli', saskin: 'Şaşkın', utangac: 'Utangaç', supheci: 'Şüpheci', sikkin: 'Sıkkın', endiseli: 'Endişeli', korkmus: 'Korkmuş', uykulu: 'Uykulu' };
  const pretty = (s) => { const t = stripNum(s).replace(/_+/g, ' ').trim(); return t.charAt(0).toLocaleUpperCase('tr') + t.slice(1); };
  const KNOWN_WORDS = { alevli: 'Alevli', gegirme: 'geğirme', el: 'El', indirme: 'indirme', gozluge: 'Gözlüğe', dokunuyor: 'dokunuyor' };
  const prettyTR = (s) => pretty(s).split(' ').map((w) => KNOWN_WORDS[w.toLowerCase()] || w).join(' ');

  function roleOf(pathParts, name, folderCount) {
    const n = norm(name), base = stripNum(n), folder = pathParts.length > 1 ? norm(pathParts[pathParts.length - 2]) : '';
    const all = pathParts.map(norm).join('/');
    if (/kareler|ornek|onizleme|preview|seffaf|contact|sheet_index/.test(n)) return { role: 'skip' };
    if (/konusurken/.test(all)) return { role: 'skip', note: 'Konuşurken göz kırpma otomatik oluşturulur' };
    // Tarif sayfaları (2×2)
    if (/(tarif|sayfa|sheet)/.test(n) || pathParts.length === 1) {
      if (/goz|eye|blink/.test(base) && /(tarif|sayfa|sheet)/.test(n)) return { role: 'sheet:eyes' };
      if (/agiz.*2|mouth.*2|agiz_ek/.test(base)) return { role: 'sheet:mouth2' };
      if (/agiz|mouth/.test(base) && /(tarif|sayfa|sheet)/.test(n)) return { role: 'sheet:mouth1' };
      if (/mimik.*2|expr.*2|mimik_ek/.test(base)) return { role: 'sheet:expr2' };
      if (/mimik|expr|ifade/.test(base) && /(tarif|sayfa|sheet)/.test(n)) return { role: 'sheet:expr1' };
      if (/(el|hand|aksiyon)/.test(base) && /(tarif|sayfa|sheet)/.test(n)) return { role: 'sheet:action' };
    }
    if (/dinlenme|temel|^rest|idle|notr|neutral|^base/.test(base) || /temel_poz/.test(folder)) return { role: 'rest' };
    if (/goz|eye|blink/.test(folder) || /yari_kapali|kisiliyor|tek_goz|wink|squint/.test(base)) {
      if (/tek_goz|wink/.test(base)) return { role: 'eye:wink' };
      if (/yari|half/.test(base)) return { role: 'eye:half' };
      if (/kisil|squint/.test(base)) return { role: 'eye:squint' };
      if (/kapali|closed|blink/.test(base)) return { role: 'eye:closed' };
    }
    if (/konusma|agiz|mouth|talk|viseme|lipsync/.test(folder)) {
      const v = VIS[base] || VIS[base.split('_')[0]];
      if (v) return { role: 'mouth:' + v };
    }
    const word = base.split('_').find((w) => EXPR[w]);
    if (/mimik|ifade|expr|emotion|duygu/.test(folder) || word) {
      if (word) return { role: 'expr:' + EXPR[word] };
      return { role: 'expr:' + base.replace(/[^a-z0-9]+/g, '').slice(0, 20) };
    }
    if (pathParts.length > 1 && folderCount[pathParts.slice(0, -1).join('/')] >= 2) {
      const id = stripNum(folder).replace(/[^a-z0-9]+/g, '_').slice(0, 24) || 'aksiyon';
      return { role: 'action:' + id, action: id, actionName: prettyTR(folder) };
    }
    return { role: 'skip' };
  }

  // Kılavuz metninden kare süreleri: "  235 ms  06_Alevli_Gegirme/01_Yanak_Sisirme.png"
  function parseDurations(text) {
    const map = {};
    for (const line of String(text).split(/\r?\n/)) {
      const m = line.match(/^\s*(\d{2,5})\s*ms\s+(\S.*\.(?:png|webp|jpe?g))\s*$/i);
      if (m) { const key = norm(m[2].split(/[\\/]/).pop()) + '|' + norm(m[2].split(/[\\/]/).slice(-2, -1)[0] || ''); if (!(key in map)) map[key] = +m[1]; }
    }
    return map;
  }

  // files: [{path: 'Paket/01_Gozler/03_Kapali.png', file}]
  async function classify(files) {
    const imgs = files.filter((f) => /\.(png|webp|jpe?g)$/i.test(f.path));
    const txts = files.filter((f) => /\.txt$/i.test(f.path));
    let durs = {};
    for (const t of txts) { try { Object.assign(durs, parseDurations(await t.file.text())); } catch (e) {} }
    // ortak kök klasörü at
    const parts = imgs.map((f) => f.path.split(/[\\/]/).filter(Boolean));
    let root = 0;
    if (parts.length && parts.every((p) => p.length > 1 && p[0] === parts[0][0])) root = 1;
    const folderCount = {};
    parts.forEach((p) => { const q = p.slice(root); if (q.length > 1) { const k = q.slice(0, -1).join('/'); folderCount[k] = (folderCount[k] || 0) + 1; } });
    const items = imgs.map((f, i) => {
      const p = parts[i].slice(root);
      const r = roleOf(p, p[p.length - 1], folderCount);
      const key = norm(p[p.length - 1]) + '|' + (p.length > 1 ? norm(p[p.length - 2]) : '');
      const order = parseInt(norm(p[p.length - 1]), 10) || 0;
      return Object.assign({ path: p.join('/'), name: p[p.length - 1], file: f.file, dur: durs[key] || null, order }, r);
    });
    // aynı role ikinci kez düşenleri atla (ilk kalsın)
    const seen = new Set();
    items.sort((a, b) => a.path.localeCompare(b.path, 'tr'));
    for (const it of items) {
      if (it.role === 'skip' || it.role.startsWith('action:')) continue;
      if (seen.has(it.role)) { it.role = 'skip'; it.note = 'Aynı rol zaten var'; } else seen.add(it.role);
    }
    const rootName = parts.length && root ? parts[0][0] : '';
    return { items, name: guessName(rootName) };
  }
  function guessName(folder) {
    let n = String(folder || '').replace(/animasyon|paketi|paket|chibi|pack|frames|kareler/gi, '').replace(/[_-]+/g, ' ').trim();
    if (!n) n = 'Yeni karakter';
    return n.charAt(0).toLocaleUpperCase('tr') + n.slice(1);
  }
  function roleLabel(role, it) {
    if (ROLE_LABEL[role]) return ROLE_LABEL[role];
    if (role.startsWith('expr:')) return 'Mimik · ' + (EXPR_LABEL[role.slice(5)] || pretty(role.slice(5)));
    if (role.startsWith('action:')) return 'Aksiyon · ' + ((it && it.actionName) || pretty(role.slice(7)));
    return role;
  }
  global.MimicClassify = { classify, roleLabel, ROLE_LABEL, EXPR_LABEL, norm };
})(window);
