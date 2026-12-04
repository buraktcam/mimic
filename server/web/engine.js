/* mimic animasyon motoru
 * - Karakter yükleme: "layers" (katmanlı) ve "frames" (tam kare) formatları
 * - Ses seviyesi → ağız, göz kırpma, kaş vurgusu, nefes, zıplama
 * - FPS sınırı ve "değişmediyse çizme" ile düşük kaynak kullanımı
 */
(function (global) {
  'use strict';

  const DEFAULTS = {
    character: '',                 // boşsa ilk karakter kullanılır
    align: 'center',               // karakterin yatay konumu: left | center | right
    brand: false,                  // yayında küçük "by buto" etiketi
    auto: { enabled: true, laugh: { enabled: true, expr: 'neseli' }, shout: { enabled: true, expr: 'saskin' },
            silence: { enabled: true, expr: 'sikkin', after: 90 } },
    idle: { enabled: true, after: 45, min: 40, max: 90, actions: {} },
    micSource: 'overlay',       // 'overlay' (OBS içinde) | 'tab' (ayar sekmesi, yedek)
    deviceId: '', deviceLabel: '',
    thresholdDb: -45,           // bunun üstü konuşma
    fullDb: -20,                // bu seviyede ağız tam açık
    fps: 30,
    blink: { enabled: true, min: 2.5, max: 6, double: 0.2, wink: 0.1 },
    visemes: { enabled: true },
    hair: { enabled: true, amount: 0.6 },
    gaze: { enabled: true, often: 0.5 },
    exprDuration: 3,
    kick: { enabled: false, channel: '', chatroomId: 0, channelId: 0, botName: 'BotRix', followPattern: 'follow|takip',
            mergeWindow: 4, events: {}, commands: [], cooldownGlobal: 30, cooldownUser: 60 },
    browEmphasis: { enabled: true, sensitivity: 0.5 },
    browRandom: { enabled: true },
    browStrength: 1,
    breathe: { enabled: true, amount: 0.5 },
    bounce: { enabled: false, amount: 0.5 },
    bodyLocked: false,
    mirror: false,
    smooth: 0.5,
    updates: { auto: true },     // yeni sürümleri kendiliğinden denetle                // geçiş yumuşaklığı: 0 = anında, 1 = en yumuşak
    // Fırlatma: sohbet komutu ve Kick olaylarıyla karaktere nesne atılır (server/throw.go ile aynı varsayılanlar)
    throw: { enabled: true, cmd: '!fırlat', cooldownGlobal: 2, cooldownUser: 15, size: 1, shake: true,
      items: [
        { id: 'kalp', name: 'Kalp', emoji: '❤️', image: '', expr: 'neseli' },
        { id: 'domates', name: 'Domates', emoji: '🍅', image: '', expr: 'kizgin' },
        { id: 'yildiz', name: 'Yıldız', emoji: '⭐', image: '', expr: 'saskin' },
        { id: 'cicek', name: 'Çiçek', emoji: '🌸', image: '', expr: 'utangac' },
        { id: 'kek', name: 'Kek', emoji: '🧁', image: '', expr: 'neseli' },
        { id: 'terlik', name: 'Terlik', emoji: '🩴', image: '', expr: 'uzgun' },
      ] },
  };

  function merge(base, over) {
    const out = Array.isArray(base) ? base.slice() : Object.assign({}, base);
    if (!over || typeof over !== 'object') return out;
    for (const k of Object.keys(over)) {
      const v = over[k];
      if (v && typeof v === 'object' && !Array.isArray(v) && base[k] && typeof base[k] === 'object') out[k] = merge(base[k], v);
      else if (v !== undefined) out[k] = v;
    }
    return out;
  }

  const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
  const rand = (a, b) => a + Math.random() * (b - a);
  const pick = (arr) => arr[(Math.random() * arr.length) | 0];
  const easeOut = (t) => 1 - Math.pow(1 - t, 3);
  const easeInOut = (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);

  // ------------------------------------------------------------ görseller
  async function loadBitmap(url) {
    const r = await fetch(url, { cache: 'no-cache' });
    if (!r.ok) throw new Error(url + ' yüklenemedi (' + r.status + ')');
    return createImageBitmap(await r.blob());
  }

  // Saydam kenarları kırp: çizim maliyeti katman boyutuna iner.
  function trimBounds(bmp) {
    const w = bmp.width, h = bmp.height;
    const c = new OffscreenCanvas(w, h);
    const g = c.getContext('2d', { willReadFrequently: true });
    g.drawImage(bmp, 0, 0);
    const d = g.getImageData(0, 0, w, h).data;
    let x0 = w, y0 = h, x1 = -1, y1 = -1;
    for (let y = 0; y < h; y++) {
      const row = y * w * 4;
      for (let x = 0; x < w; x++) {
        if (d[row + x * 4 + 3] > 2) {
          if (x < x0) x0 = x; if (x > x1) x1 = x;
          if (y < y0) y0 = y; if (y > y1) y1 = y;
        }
      }
    }
    if (x1 < 0) return { x: 0, y: 0, w: 1, h: 1, empty: true };
    return { x: x0, y: y0, w: x1 - x0 + 1, h: y1 - y0 + 1 };
  }

  // Bir görsel parçası: kaynak + kırpma kutusu + çıktı ölçeğine hazırlanmış bitmap
  class Piece {
    constructor(src, box) { this.src = src; this.box = box; this.ready = null; this.scale = 0; }
    async prepare(scale) {
      if (this.scale === scale && this.ready) return;
      const b = this.box, pad = 2;
      const sx = Math.max(0, b.x - pad), sy = Math.max(0, b.y - pad);
      const sw = Math.min(this.src.width - sx, b.w + pad * 2), sh = Math.min(this.src.height - sy, b.h + pad * 2);
      const ow = Math.max(1, Math.round(sw * scale)), oh = Math.max(1, Math.round(sh * scale));
      if (this.ready && this.ready.close) this.ready.close();
      this.ready = await createImageBitmap(this.src, sx, sy, sw, sh, { resizeWidth: ow, resizeHeight: oh, resizeQuality: 'high' });
      this.dx = sx * scale; this.dy = sy * scale; this.dw = ow; this.dh = oh;
      this.scale = scale;
    }
    draw(g) { if (this.ready && !this.box.empty) g.drawImage(this.ready, this.dx, this.dy, this.dw, this.dh); }
  }

  // ------------------------------------------------------------ karakter
  class Character {
    static async load(id) {
      const base = '/characters/' + encodeURIComponent(id) + '/';
      const r = await fetch(base + 'character.json', { cache: 'no-cache' });
      if (!r.ok) throw new Error('"' + id + '" karakteri bulunamadı');
      const cfg = await r.json();
      const ch = new Character(id, cfg);
      const cache = new Map();
      const piece = async (file) => {
        if (!file) return null;
        if (!cache.has(file)) cache.set(file, (async () => {
          const bmp = await loadBitmap(base + file.split('/').map(encodeURIComponent).join('/'));
          return new Piece(bmp, trimBounds(bmp));
        })());
        return cache.get(file);
      };
      if (cfg.format === 'frames') await ch._loadFrames(piece);
      else await ch._loadLayers(piece);
      ch.pieces = [...new Set(await Promise.all([...cache.values()]))];
      return ch;
    }

    constructor(id, cfg) {
      this.id = id; this.cfg = cfg; this.format = cfg.format === 'frames' ? 'frames' : 'layers';
      this.layers = []; this.mouthLevels = 1; this.w = 0; this.h = 0;
      this.hasBrows = false; this.eyeStates = new Set(); this.visemes = null; this.hasHair = false; this.hasGaze = false;
      this.expressions = {}; this.actions = {}; this.bodyIdx = -1;
    }
    // Kadraj: tuvalin karakteri içeren kısmı (efektler kadraj dışına taşabilir)
    _view() {
      const v = Array.isArray(this.cfg.view) && this.cfg.view.length === 4 ? this.cfg.view.map(Number) : [0, 0, this.w, this.h];
      [this.vx, this.vy, this.vw, this.vh] = v;
    }
    get hasBlink() { return this.eyeStates.has('closed'); }
    get hasBlinkHalf() { return this.eyeStates.has('half'); }
    // UI için: karakterin desteklediği özellikler
    describe() {
      return { mouthLevels: this.mouthLevels, visemes: this.visemes, eyeStates: [...this.eyeStates], brows: this.hasBrows,
        expressions: Object.values(this.expressions).map((e) => ({ id: e.id, name: e.name })),
        actions: Object.values(this.actions).map((a) => ({ id: a.id, name: a.name, mode: a.mode })) };
    }

    async _loadLayers(piece) {
      for (const L of this.cfg.layers || []) {
        const t = L.type || 'image';
        if (t === 'image') this.layers.push({ t, p: await piece(L.file) });
        else if (t === 'eyes') {
          // Göz durumları: {states:{half,squint,closed,wink,...}} veya eski half/closed/open anahtarları
          const names = Object.assign({}, L.states || {});
          for (const k of ['half', 'closed']) if (L[k] && !names[k]) names[k] = L[k];
          const states = {};
          for (const k of Object.keys(names)) states[k] = await piece(names[k]);
          const e = { t, open: await piece(L.open), states };
          for (const k of Object.keys(states)) this.eyeStates.add(k);
          this.layers.push(e);
        } else if (t === 'brow') {
          const p = await piece(L.file);
          this.layers.push({ t, p, raise: +L.raise || 8, tilt: +L.tilt || 0, cx: p.box.x + p.box.w / 2, cy: p.box.y + p.box.h / 2 });
          this.hasBrows = true;
        } else if (t === 'hair') {
          // Saç salınımı: aynı saçın kopyası dilimlenip kaydırılır (kökten uzaklaştıkça daha çok)
          const p = await piece(L.file);
          if (p) this.layers.push({ t, p, rootY: +L.rootY || (p.box.y + (L.dir === 'up' ? p.box.h : 0)), dir: L.dir === 'up' ? 'up' : 'down',
            amount: +L.amount || 10, lift: +L.lift || 0.5 });
          this.hasHair = true;
        } else if (t === 'gaze') {
          const eyes = [];
          for (const e of L.eyes || []) eyes.push({ socket: await piece(e.socket), iris: await piece(e.iris) });
          const r = L.range || [8, 4];
          this.layers.push({ t, eyes, rx: +r[0] || 8, ry: +r[1] || 4 });
          this.hasGaze = true;
        } else if (t === 'brows') {
          this.layers.push({ t, normal: await piece(L.normal), up: await piece(L.up) });
          this.hasBrows = true;
        } else if (t === 'mouth') {
          const levels = [];
          for (const lv of L.levels || []) {
            const arr = Array.isArray(lv) ? lv : [lv];
            levels.push(await Promise.all(arr.map(piece)));
          }
          const visemes = {};
          for (const k of Object.keys(L.visemes || {})) visemes[k] = await piece(L.visemes[k]);
          if (!levels.length && Object.keys(visemes).length) {
            // Sadece visem verilmişse açıklığa göre seviye üret
            const v = (k) => visemes[k] ? [visemes[k]] : [];
            levels.push([], [].concat(v('I'), v('U'), v('MBP')), [].concat(v('E'), v('O'), v('L')), [].concat(v('A')));
          }
          this.mouthLevels = Math.max(this.mouthLevels, levels.length);
          this.visemes = Object.keys(visemes).length ? Object.keys(visemes) : this.visemes;
          this.layers.push({ t, levels, visemes });
        }
      }
      // Mimikler: yüz yaması (göz/kaş/yanak) + sessizken ağız yaması
      this.expressions = {};
      for (const k of Object.keys(this.cfg.expressions || {})) {
        const E = this.cfg.expressions[k];
        this.expressions[k] = { id: k, name: E.name || k, face: await piece(E.face), mouth: await piece(E.mouth), talk: E.talk !== false };
      }
      // Aksiyonlar: gövdeyi geçici olarak değiştiren kare dizileri (ör. el indirme)
      this.actions = {};
      for (const k of Object.keys(this.cfg.actions || {})) {
        const A = this.cfg.actions[k];
        const frames = [];
        for (const f of A.frames || []) frames.push({ p: await piece(Array.isArray(f) ? f[0] : f.file), d: +(Array.isArray(f) ? f[1] : f.duration) || 0 });
        if (frames.length) this.actions[k] = { id: k, name: A.name || k, mode: ['toggle', 'play'].includes(A.mode) ? A.mode : 'once', hold: +A.hold || 2500,
          xfade: A.crossfade == null ? 80 : +A.crossfade, face: A.face !== false, idle: A.idle !== false, frames };
      }
      this.bodyIdx = this.layers.findIndex((l) => l.t === 'image');
      const first = this.layers.find((l) => l.p) || this.layers[0];
      const src = first && (first.p || first.open);
      this.w = (this.cfg.size && this.cfg.size[0]) || (src ? src.src.width : 512);
      this.h = (this.cfg.size && this.cfg.size[1]) || (src ? src.src.height : 512);
      this._view();
    }

    async _loadFrames(piece) {
      const frames = [];
      for (const f of this.cfg.frames || []) {
        frames.push({ p: await piece(f.file), mouth: +f.mouth || 0, eyes: f.eyes || 'open', brows: f.brows || 'normal' });
      }
      if (!frames.length) throw new Error('Karakterde hiç kare yok');
      this.frames = frames;
      this.mouthLevels = Math.max(...frames.map((f) => f.mouth)) + 1;
      frames.forEach((f) => { if (f.eyes !== 'open') this.eyeStates.add(f.eyes); });
      this.hasBrows = frames.some((f) => f.brows === 'up');
      this.w = frames[0].p.src.width; this.h = frames[0].p.src.height;
      this._view();
      this._lookup = new Map();
    }

    // Tam kare formatı için en uygun kare(ler): ağız > göz > kaş önceliği
    framesFor(mouth, eyes, brows) {
      const key = mouth + '|' + eyes + '|' + brows;
      let res = this._lookup.get(key);
      if (res) return res;
      const levels = [...new Set(this.frames.map((f) => f.mouth))].sort((a, b) => Math.abs(a - mouth) - Math.abs(b - mouth) || a - b);
      const eyeOrder = eyes === 'open' ? ['open'] : eyes === 'wink' ? ['wink', 'open']
        : [eyes].concat(eyes === 'closed' ? ['squint', 'half'] : eyes === 'squint' ? ['closed', 'half'] : ['squint', 'closed'], ['open']);
      const browOrder = brows === 'up' ? ['up', 'normal'] : ['normal', 'up'];
      outer: for (const m of levels) {
        for (const e of eyeOrder) for (const b of browOrder) {
          const c = this.frames.filter((f) => f.mouth === m && f.eyes === e && f.brows === b);
          if (c.length) { res = c; break outer; }
        }
      }
      res = res || [this.frames[0]];
      this._lookup.set(key, res);
      return res;
    }

    async prepare(scale) { await Promise.all(this.pieces.map((p) => p.prepare(scale))); }
  }

  // ------------------------------------------------------------ mikrofon
  // Spektrum özeti: [düşük 250-800, orta 800-1500, yüksek 1500-3200, sürtünme 3500-7500] oranları + [F1, F2] (Hz, tahmini)
  let envBuf = null;
  function spectrumBands(an, fbuf, sampleRate) {
    an.getFloatFrequencyData(fbuf);
    const hz = sampleRate / an.fftSize;
    // Biçimlendirici (formant) tahmini: harmonikleri yumuşatılmış zarfta tepe arama
    if (!envBuf || envBuf.length !== fbuf.length) envBuf = new Float32Array(fbuf.length);
    const lim = Math.min(fbuf.length - 1, Math.ceil(3200 / hz)), R = Math.max(2, Math.round(160 / hz));
    for (let k = 1; k <= lim; k++) {
      let acc = 0, n = 0;
      for (let j = Math.max(1, k - R); j <= Math.min(lim, k + R); j++) { const w = R + 1 - Math.abs(j - k); acc += Math.pow(10, Math.max(-140, fbuf[j]) / 20) * w; n += w; }
      envBuf[k] = acc / n;
    }
    // yerel tepeler arasından, spektrum eğimi telafi edilerek (yüksek frekanslar doğal olarak zayıf)
    const peak = (lo, hi, tilt) => {
      let bk = -1, bv = -1;
      const a = Math.max(2, Math.floor(lo / hz)), b = Math.min(lim - 1, Math.ceil(hi / hz));
      for (let k = a; k <= b; k++) if (envBuf[k] >= envBuf[k - 1] && envBuf[k] >= envBuf[k + 1]) { const v = envBuf[k] * Math.pow(k * hz / 500, tilt); if (v > bv) { bv = v; bk = k; } }
      if (bk < 0) for (let k = a; k <= b; k++) if (envBuf[k] > bv) { bv = envBuf[k]; bk = k; }
      return bk * hz;
    };
    const F1 = peak(250, 950, 0.5); let F2 = peak(Math.max(F1 + 180, 650), 2900, 0.6);
    const edges = [250, 800, 1500, 3200, 3500, 7500];
    const e = [0, 0, 0, 0];
    const band = (lo, hi, i) => {
      const a = Math.max(1, Math.floor(lo / hz)), b = Math.min(fbuf.length - 1, Math.ceil(hi / hz));
      for (let k = a; k <= b; k++) { const v = fbuf[k]; if (v > -140) e[i] += Math.pow(10, v / 10); }
    };
    band(edges[0], edges[1], 0); band(edges[1], edges[2], 1); band(edges[2], edges[3], 2); band(edges[4], edges[5], 3);
    const tot = e[0] + e[1] + e[2] + e[3] + 1e-12;
    // yüksek bantta enerji yokken çok yüksek F2 aslında F3'tür (o, u gibi arka sesliler): alçakta ara
    if (F2 > 1800) {
      // alçak bölgede gerçek bir tepe var ve yüksek tepeden belirgin güçlüyse o F2'dir
      const a = Math.max(2, Math.floor((F1 + 180) / hz)), b = Math.min(lim - 1, Math.ceil(1400 / hz)), hk = Math.round(F2 / hz);
      let bk = -1, bv = 0;
      for (let k = a + 1; k < b; k++) if (envBuf[k] > envBuf[k - 1] && envBuf[k] > envBuf[k + 1] && envBuf[k] > bv) { bv = envBuf[k]; bk = k; }
      if (bk > 0 && bv > envBuf[hk] * 2.2) F2 = bk * hz;
      else if (e[2] < e[1] * 0.5) {
        // arka sesli (o, u): 1500 Hz üstünde neredeyse enerji yok; F2'yi alçak bölgenin ağırlık merkezinden al
        let sw = 0, sk = 0;
        for (let k = a; k <= b; k++) { sw += envBuf[k]; sk += envBuf[k] * k; }
        if (sw > 0) F2 = (sk / sw) * hz;
      }
    }
    return [e[0] / tot, e[1] / tot, e[2] / tot, e[3] / tot, Math.round(F1), Math.round(F2)];
  }

  class Mic {
    constructor() { this.ctx = null; this.stream = null; this.an = null; this.buf = null; this.fbuf = null; this.info = null; }
    async start(deviceId, deviceLabel) {
      this.stop();
      const base = { echoCancellation: false, noiseSuppression: false, autoGainControl: false, channelCount: 1 };
      let stream = null;
      if (deviceId) {
        try { stream = await navigator.mediaDevices.getUserMedia({ audio: Object.assign({ deviceId: { exact: deviceId } }, base) }); } catch (e) { stream = null; }
      }
      if (!stream && deviceLabel) {
        try {
          const devs = await navigator.mediaDevices.enumerateDevices();
          const d = devs.find((x) => x.kind === 'audioinput' && x.label === deviceLabel);
          if (d) stream = await navigator.mediaDevices.getUserMedia({ audio: Object.assign({ deviceId: { exact: d.deviceId } }, base) });
        } catch (e) { stream = null; }
      }
      if (!stream) stream = await navigator.mediaDevices.getUserMedia({ audio: base });
      this.stream = stream;
      this.ctx = new (global.AudioContext || global.webkitAudioContext)({ latencyHint: 'interactive' });
      const src = this.ctx.createMediaStreamSource(stream);
      this.an = this.ctx.createAnalyser();
      this.an.fftSize = 1024; this.an.smoothingTimeConstant = 0.1;
      src.connect(this.an);
      this.buf = new Float32Array(this.an.fftSize);
      this.fbuf = new Float32Array(this.an.frequencyBinCount);
      const tr = stream.getAudioTracks()[0];
      this.info = { label: tr ? tr.label : '', id: tr && tr.getSettings ? tr.getSettings().deviceId : '' };
      if (this.ctx.state !== 'running') { try { await this.ctx.resume(); } catch (e) {} }
      return this.info;
    }
    get running() { return !!(this.ctx && this.ctx.state === 'running'); }
    resume() { if (this.ctx && this.ctx.state !== 'running') this.ctx.resume().catch(() => {}); }
    db() {
      if (!this.an) return -100;
      this.an.getFloatTimeDomainData(this.buf);
      // yalnızca en yeni ~10 ms: tepki gecikmesi kısalır
      const n = Math.min(this.buf.length, Math.round(this.ctx.sampleRate * 0.0105));
      let s = 0;
      for (let i = this.buf.length - n; i < this.buf.length; i++) s += this.buf[i] * this.buf[i];
      const rms = Math.sqrt(s / n);
      return rms > 1e-6 ? 20 * Math.log10(rms) : -100;
    }
    // Yalnızca sesli harf modu açıksa çağrılır (ek maliyet: tek FFT okuması)
    bands() { return this.an ? spectrumBands(this.an, this.fbuf, this.ctx.sampleRate) : null; }
    stop() {
      if (this.stream) this.stream.getTracks().forEach((t) => t.stop());
      if (this.ctx) this.ctx.close().catch(() => {});
      this.ctx = this.stream = this.an = null;
    }
  }

  // Türkçe sesli harflerin ortalama biçimlendiricileri (F1, F2 Hz; konuşmacıya göre ölçeklenir)
  const VOWELS = [
    ['A', 760, 1320], ['A', 700, 1200],            // a
    ['E', 560, 1950],                              // e
    ['I', 400, 1520],                              // ı
    ['I', 320, 2300],                              // i
    ['O', 520, 950],                               // o
    ['O', 470, 1550],                              // ö
    ['U', 350, 850],                               // u
    ['U', 320, 1750],                              // ü
  ];
  const vstate = { f2med: 1500, n: 0 };
  // Sesli harf tahmini: biçimlendiricilerden en yakın Türkçe sesli harf; sürtünmeli sesler (f, v, s, ş, z) için yüksek bant
  function guessViseme(sp, level, have) {
    if (!sp) return null;
    const [lo, mid, hi, fr, F1, F2] = sp;
    let v;
    if (fr > 0.42 && level < 0.55) v = 'FV';
    else if (F1 > 0 && F2 > 0) {
      // konuşmacı ölçeği: sesli bölümlerde F2'nin kayan ortancası (kadın/erkek sesi farkı)
      if (lo + mid > 0.55 && F2 > 700 && F2 < 2700) { vstate.n++; vstate.f2med = clamp(vstate.f2med + (F2 > vstate.f2med ? 1 : -1) * (vstate.n < 60 ? 12 : 3), 1300, 1850); }
      const k = clamp(vstate.f2med / 1550, 0.9, 1.2);
      let best = 1e9;
      for (const [id, a, b] of VOWELS) {
        const d1 = Math.log(F1 / (a * k)), d2 = Math.log(F2 / (b * k));
        const d = d1 * d1 * 1.4 + d2 * d2;
        if (d < best) { best = d; v = id; }
      }
      // çok kısık ve kapalı sesler (m, n) dudakları yaklaştırır
      if (level < 0.18 && (v === 'A' || v === 'E')) v = 'I';
    } else if (hi > 0.30) v = level > 0.5 ? 'E' : 'I';
    else if (mid / (lo + mid + 1e-9) > 0.42) v = 'A';
    else v = level > 0.45 ? 'O' : 'U';
    if (v === 'E' && level < 0.4 && Math.random() < 0.12) v = 'L';
    // karakterde yoksa yakın şekle düş
    const fb = { FV: ['I', 'E'], L: ['E', 'I'], I: ['E'], E: ['I', 'A'], U: ['O'], O: ['U', 'A'], A: ['O', 'E'] };
    if (have.has(v)) return v;
    for (const x of fb[v] || []) if (have.has(x)) return x;
    return null;
  }

  const exprFadeHalf = (s) => 1 + clamp(+s.smooth, 0, 1) * 160;

  // ------------------------------------------------------------ animatör
  class Animator {
    constructor() {
      this.s = merge(DEFAULTS, {});
      this.level = 0;
      this.talking = false; this.lastLoud = -1e9;
      this.mouthIdx = 0; this.mouthPick = 0; this.mouthSince = 0; this.viseme = null;
      this.slowDb = -30; this.fastDb = -60;
      this.blinkSeq = null; this.nextBlink = 0;
      this.brow = 0; this.browAnim = null; this.browCooldown = 0; this.nextRandomBrow = 0;
      this.breatheW = 1; this.bounce = 0; this.kick = null;
      this.mouthLevels = 1; this.nVariants = [1];
      this.ch = null; this.expr = null; this.act = null; this.actHeld = null;
      this.hx = 0; this.hvx = 0; this.hy = 0; this.hvy = 0; this.prevBody = 0;
      this.gx = 0; this.gy = 0; this.gaze = null; this.nextGaze = 0;
      this.shake = null; this.pk = 0; this.dipUntil = 0; this.visCand = null; this.visCandN = 0;
      this.exprPrev = null; this.lastBlink = 0; this.wasTalking = false; this.talkSince = 0;
      this.onsets = []; this.prevX = 0; this.autoCd = {}; this.shoutSince = 0; this.lastActivity = 0; this.nextIdle = 0; this.autoTag = null;
    }
    setSettings(s) { this.s = merge(DEFAULTS, s); }
    setCharacter(ch) {
      this.ch = ch;
      this.mouthLevels = ch.mouthLevels;
      const m = ch.format === 'layers' ? ch.layers.find((l) => l.t === 'mouth') : null;
      this.nVariants = m ? m.levels.map((l) => l.length) : null;
      this.visemeSet = new Set(ch.visemes || []);
      // Göz kırpma dizisi: karakterin kendi dizisi (varsa), yoksa yarım→kapalı→yarım
      const cfgSeq = ch.cfg.blink && Array.isArray(ch.cfg.blink.sequence) ? ch.cfg.blink.sequence : null;
      let seq = cfgSeq ? cfgSeq.filter((x) => ch.eyeStates.has(x[0])).map((x) => [x[0], +x[1] || 60]) : null;
      if (!seq || !seq.length) seq = ch.hasBlinkHalf ? [['half', 45], ['closed', 85], ['half', 45]] : ch.hasBlink ? [['closed', 120]] : [];
      this.blinkOne = seq;
      const w = ch.cfg.blink && ch.cfg.blink.wink;
      this.winkCfg = w && ch.eyeStates.has(w.state || 'wink') ? { state: w.state || 'wink', hold: +w.hold || 320 } : null;
      this.mouthIdx = 0; this.viseme = null; this.expr = null; this.exprPrev = null; this.act = null; this.actHeld = null;
    }

    // ---- dış tetikleyiciler (ayar sayfası, ileride Kick olayları)
    trigger(kind, id, opts, now) {
      opts = opts || {};
      if (!this.ch) return false;
      if (kind === 'expression') {
        if (id === '__none') { this._setExpr(null, now); return true; }
        if (!this.ch.expressions[id]) return false;
        if (!opts.auto) this.lastActivity = now;
        const dur = (+opts.duration || this.s.exprDuration || 3) * 1000;
        // Aynı ifade sürerken tekrar gelirse süreyi uzat (birleştirme)
        if (this.expr && this.expr.id === id) this.expr.until = Math.min(this.expr.until + dur * 0.6, now + dur * 3);
        else this._setExpr({ id, until: now + dur, auto: opts.auto || null }, now);
        return true;
      }
      if (kind === 'action') {
        const A = this.ch.actions[id];
        if (!A) return false;
        if (A.mode === 'toggle') {
          if (this.act && this.act.id === id) return true; // oynarken yok say
          const down = this.actHeld === id;
          this.act = { id, A, t0: now, dir: down ? -1 : 1 };
          return true;
        }
        if (this.act && this.act.id === id) return true; // oynarken tekrar gelirse yok say
        if (!opts.auto) this.lastActivity = now;
        this.act = { id, A, t0: now, dir: 1, hold: +opts.hold || A.hold };
        return true;
      }
      if (kind === 'motion') {
        if (id === 'brow') { this._raise(now, 1); return true; }
        if (id === 'jump') { this.kick = { t0: now, amp: +opts.amount || 1 }; this.hvx += (Math.random() < 0.5 ? -1 : 1) * 11; this.hvy -= 6; return true; }
      }
      return false;
    }

    // Aksiyon zaman çizelgesi → [kare indeksi (-1 = normal gövde), önceki kare, geçiş oranı]
    _timeline(A, dir) {
      const F = A.frames, n = F.length, list = [];
      let t = 0;
      if (dir > 0) { for (let i = 0; i < n; i++) { list.push([i, t]); if (i < n - 1) t += F[i].d || 150; } return { list, first: -1 }; }
      for (let i = n - 2; i >= -1; i--) { list.push([i, t]); t += i >= 0 ? F[i].d || 150 : 0; }
      return { list, first: n - 1 };
    }
    _frameAt(tl, time, xf) {
      const L = tl.list;
      let k = 0;
      for (let i = 0; i < L.length; i++) if (time >= L[i][1]) k = i;
      const prev = k > 0 ? L[k - 1][0] : tl.first;
      return { r: [L[k][0], prev, Math.min(1, Math.max(0, (time - L[k][1]) / xf))], end: L[L.length - 1][1] + xf };
    }
    _actionFrame(now) {
      const a = this.act;
      if (!a) {
        if (this.actHeld && this.ch.actions[this.actHeld]) return [this.ch.actions[this.actHeld].frames.length - 1, -1, 1];
        return [-1, -1, 1];
      }
      const xf = Math.max(1, a.A.xfade), el = now - a.t0;
      if (a.A.mode === 'toggle') {
        const f = this._frameAt(this._timeline(a.A, a.dir), el, xf);
        if (el >= f.end) { this.actHeld = a.dir > 0 ? a.id : null; this.act = null; }
        return f.r;
      }
      if (a.A.mode === 'play') {
        // ileri oynat, son kareden normal gövdeye yumuşak geçiş
        const F = a.A.frames; let total = 0;
        for (const f of F) total += f.d || 150;
        if (el < total) return this._frameAt(this._timeline(a.A, 1), el, xf).r;
        const t = el - total;
        if (t >= xf) { this.act = null; return [-1, -1, 1]; }
        return [-1, F.length - 1, t / xf];
      }
      const fw = this._frameAt(this._timeline(a.A, 1), el, xf);
      if (el < fw.end + a.hold) return fw.r;
      const rv = this._frameAt(this._timeline(a.A, -1), el - fw.end - a.hold, xf);
      if (el - fw.end - a.hold >= rv.end) { this.act = null; return [-1, -1, 1]; }
      return rv.r;
    }

    // db: anlık seviye (dBFS); now: ms; dt: sn; sp: spektrum bantları (isteğe bağlı)
    update(db, now, dt, sp) {
      const s = this.s;
      const thr = s.thresholdDb, full = Math.max(s.fullDb, thr + 3);
      const x = clamp((db - thr) / (full - thr), 0, 1);
      const tau = x > this.level ? 0.012 : 0.07;
      this.level += (x - this.level) * (1 - Math.exp(-dt / tau));

      if (db > thr) this.lastLoud = now;
      this.talking = now - this.lastLoud < 140;
      if (this.talking && !this.wasTalking) this.talkSince = now;
      // Hece aralarını yakala: kısa süreli tepe izi; ses tepenin belirgin altına düşünce ağız bir an kapanır
      this.pk = Math.max(x, this.pk * Math.exp(-dt / 0.16));
      if (this.talking && this.pk > 0.22 && x < this.pk * 0.32 && x < 0.3) this.dipUntil = now + 55;

      // Ağız seviyesi (histerezis + en kısa gösterim süresi)
      const n = this.mouthLevels;
      let target = 0;
      const dip = now < this.dipUntil;
      if (this.talking && n > 1 && !dip) {
        const f = this.level * (n - 1);
        target = clamp(Math.ceil(f - 0.15), 1, n - 1);
        if (this.mouthIdx > 0 && Math.abs(f - (this.mouthIdx - 0.5)) < 0.62) target = this.mouthIdx;
      }
      const useVis = s.visemes.enabled && this.visemeSet && this.visemeSet.size > 0;
      // açılış beklemesiz (gecikme hissi olmasın), şekil değişimi en az ~55 ms sürer
      if (now - this.mouthSince > 55 || (this.mouthIdx === 0 && target > 0) || (target === 0 && !this.talking)) {
        let vis = null;
        if (useVis && this.talking) {
          // Kelime ve hece arası kısa kapanma: dudaklar bir an kapanır (M/B/P)
          if ((x < 0.06 || dip) && this.visemeSet.has('MBP')) vis = 'MBP';
          else if (target > 0) {
            const g = guessViseme(sp, this.level, this.visemeSet);
            // titremeyi önle: yeni şekil art arda iki kez görülünce geç (kapalıdan açılırken hemen)
            if (g === this.viseme || this.mouthIdx === 0 || !this.viseme) { vis = g; this.visCandN = 0; }
            else if (g === this.visCand && ++this.visCandN >= 1) { vis = g; this.visCandN = 0; }
            else { this.visCand = g; this.visCandN = 0; vis = this.viseme; }
          }
        }
        if (target !== this.mouthIdx || vis !== this.viseme) {
          if (target !== this.mouthIdx) {
            const nv = this.nVariants ? this.nVariants[target] || 1 : 1;
            this.mouthPick = nv > 1 ? (Math.random() * nv) | 0 : 0;
          }
          this.mouthIdx = target; this.viseme = vis; this.mouthSince = now;
        }
      }

      // İfade süresi
      if (this.expr && now > this.expr.until) this._setExpr(null, now);
      this._autoReact(now, x, sp);
      const expr = this.expr && this.ch.expressions[this.expr.id];
      const exprFade = this._fadeMs(true);
      const exprA = expr ? clamp((now - this.expr.t0) / exprFade, 0, 1) : 0;
      let prevA = 0;
      if (this.exprPrev) { prevA = 1 - clamp((now - this.exprPrev.t0) / exprFade, 0, 1); if (prevA <= 0 || !this.ch.expressions[this.exprPrev.id]) this.exprPrev = null; }
      const exprFull = expr && exprA >= 1;

      // Doğal kırpma: konuşma bitip duraksayınca, mimik değişirken; konuşurken daha seyrek
      if (this.wasTalking && !this.talking && now - this.talkSince > 900 && now - this.lastBlink > 1300 && Math.random() < 0.65) this.nextBlink = Math.min(this.nextBlink || 1e15, now + rand(90, 260));
      this.wasTalking = this.talking;
      // Göz kırpma (mimik tam görünürken kırpma yok)
      if (s.blink.enabled && this.blinkOne && this.blinkOne.length && !exprFull) {
        if (!this.nextBlink) this.nextBlink = now + rand(800, 2500);
        if (!this.blinkSeq && now >= this.nextBlink) {
          let seq;
          if (this.winkCfg && Math.random() < s.blink.wink) seq = [[this.winkCfg.state, this.winkCfg.hold]];
          else {
            seq = this.blinkOne.slice();
            if (Math.random() < s.blink.double) seq.push(['open', 110], ...this.blinkOne);
          }
          this.blinkSeq = { seq, t0: now }; this.lastBlink = now;
          const mn = Math.max(0.8, s.blink.min), mx = Math.max(mn + 0.2, s.blink.max);
          this.nextBlink = now + rand(mn, mx) * 1000 * (this.talking ? 1.4 : 1);
        }
      } else if (!s.blink.enabled) { this.blinkSeq = null; this.nextBlink = 0; }
      if (exprFull) this.blinkSeq = null;
      let eyes = 'open';
      if (this.blinkSeq) {
        let t = now - this.blinkSeq.t0, done = true;
        for (const [st, d] of this.blinkSeq.seq) { if (t < d) { eyes = st; done = false; break; } t -= d; }
        if (done) this.blinkSeq = null;
      }

      // Kaş: vurgu + ara sıra rastgele
      this.fastDb += (db - this.fastDb) * (1 - Math.exp(-dt / 0.06));
      if (this.talking && db > thr) this.slowDb += (db - this.slowDb) * (1 - Math.exp(-dt / 2.5));
      if (s.browEmphasis.enabled && this.talking && now > this.browCooldown && !this.browAnim) {
        const need = 10 - 7 * clamp(s.browEmphasis.sensitivity, 0, 1);
        if (this.fastDb > this.slowDb + need && this.fastDb > thr + 6) this._raise(now, 1);
      }
      if (s.browRandom.enabled) {
        if (!this.nextRandomBrow) this.nextRandomBrow = now + rand(6000, 14000);
        if (now >= this.nextRandomBrow) {
          if (!this.browAnim) this._raise(now, rand(0.55, 0.9));
          this.nextRandomBrow = now + (this.talking ? rand(8000, 16000) : rand(14000, 30000));
        }
      }
      if (this.browAnim) {
        const a = this.browAnim, t = now - a.t0;
        const up = 130, hold = a.hold, down = 300;
        let k;
        if (t < up) k = easeOut(t / up);
        else if (t < up + hold) k = 1;
        else if (t < up + hold + down) k = 1 - easeInOut((t - up - hold) / down);
        else { k = 0; this.browAnim = null; }
        this.brow = k * a.amp;
      } else this.brow = 0;

      // Gövde: sessizken nefes, konuşurken zıplama, tetiklenen zıplama
      const locked = s.bodyLocked;
      const bw = !locked && s.breathe.enabled && !this.talking ? 1 : 0;
      this.breatheW += (bw - this.breatheW) * (1 - Math.exp(-dt / 0.35));
      const bt = !locked && s.bounce.enabled ? this.level : 0;
      this.bounce += (bt - this.bounce) * (1 - Math.exp(-dt / (bt > this.bounce ? 0.04 : 0.12)));
      let hop = 0;
      if (this.kick) {
        const t = (now - this.kick.t0) / 420;
        if (t >= 1) this.kick = null; else hop = Math.sin(Math.PI * t) * this.kick.amp * (t < 0.5 ? 1 : 1 - (t - 0.5) * 0.6);
      }

      // Saç: yaylı salınım (gövdenin dikey hızına gecikmeli tepki + boşta hafif dalga)
      let hairX = 0, hairY = 0;
      if (s.hair.enabled && this.ch && this.ch.hasHair) {
        const body = this.bounce * clamp(s.bounce.amount, 0, 1) + hop * 0.9 + this.breatheW * 0.15 * Math.sin(now / 1000 * 2 * Math.PI / 3.8);
        const vb = dt > 0 ? (body - this.prevBody) / dt : 0;
        this.prevBody = body;
        const k = 60, c = 7;
        this.hvy += (-k * this.hy - c * this.hvy - vb * 9) * dt; this.hy += this.hvy * dt;
        this.hvx += (-k * this.hx - c * this.hvx + (this.talking ? (Math.random() - 0.5) * 30 * this.level : 0)) * dt; this.hx += this.hvx * dt;
        this.hx = clamp(this.hx, -1.6, 1.6); this.hy = clamp(this.hy, -1.6, 1.6);
        const idle = 0.28 * Math.sin(now / 1000 * 2 * Math.PI / 4.3) + 0.12 * Math.sin(now / 1000 * 2 * Math.PI / 2.1 + 1.3);
        const amt = clamp(s.hair.amount, 0, 1.5);
        hairX = (this.hx + idle) * amt; hairY = this.hy * amt;
      }
      // Bakış: ara sıra yana/aşağı (sohbete) bakıp geri dönme
      let gazeX = 0, gazeY = 0;
      if (s.gaze.enabled && this.ch && this.ch.hasGaze && !expr && !this.exprPrev) {
        const often = clamp(s.gaze.often, 0.05, 1);
        if (!this.nextGaze) this.nextGaze = now + rand(2500, 6000);
        if (!this.gaze && now >= this.nextGaze) {
          const opts = [[-1, 0.2], [1, 0.2], [-0.7, 0.9], [0.7, 0.9], [0, 1], [-1, -0.3]];
          const o = pick(opts);
          this.gaze = { x: o[0] * rand(0.6, 1), y: o[1] * rand(0.5, 1), until: now + rand(600, 1800) };
        }
        if (this.gaze && now > this.gaze.until) { this.gaze = null; this.nextGaze = now + rand(3000, 9000) / (0.4 + often) * (this.talking ? 1.6 : 1); }
        const tx = this.gaze ? this.gaze.x : 0, ty = this.gaze ? this.gaze.y : 0;
        const f = 1 - Math.exp(-dt / 0.045);
        this.gx += (tx - this.gx) * f; this.gy += (ty - this.gy) * f;
        if (Math.abs(this.gx) < 0.01) this.gx = 0; if (Math.abs(this.gy) < 0.01) this.gy = 0;
        gazeX = this.gx; gazeY = this.gy;
      } else { this.gx = this.gy = 0; this.gaze = null; }

      const [actFrame, actPrev, actMix] = this._actionFrame(now);
      const actId = this.act ? this.act.id : this.actHeld;
      const [shakeX, shakeR] = this._shakeAt(now);

      return {
        mouth: this.mouthIdx, pick: this.mouthPick, viseme: this.viseme, eyes,
        brow: this.brow * clamp(s.browStrength, 0, 2),
        breathe: this.breatheW * clamp(s.breathe.amount, 0, 1) * Math.sin(now / 1000 * 2 * Math.PI / 3.8),
        bounce: this.bounce * clamp(s.bounce.amount, 0, 1) + hop * 0.9,
        talking: this.talking, level: this.level,
        expr: expr ? expr.id : null, exprA, exprPrev: this.exprPrev ? this.exprPrev.id : null, prevA,
        t: now, mouthFade: this._fadeMs(false),
        act: actId, actFrame, actPrev, actMix,
        hairX, hairY, gazeX, gazeY, auto: this.expr && this.expr.auto || null, shakeX, shakeR,
      };
    }
    // Sesten otomatik mimik + boşta aksiyon
    _autoReact(now, x, sp) {
      const s = this.s, A = s.auto, ch = this.ch;
      if (!ch) return;
      const has = (id) => id && ch.expressions[id];
      const cd = (k, ms) => { if ((this.autoCd[k] || 0) > now) return false; this.autoCd[k] = now + ms; return true; };
      if (this.talking) this.lastActivity = Math.max(this.lastActivity, now);
      // uzun sessizlik ifadesi konuşunca kalkar
      if (this.expr && this.expr.auto === 'silence' && this.talking) this._setExpr(null, now);
      if (A.enabled) {
        // hece başlangıçları (kahkaha: düzenli ve hızlı ardışık patlamalar)
        if (x > 0.35 && this.prevX <= 0.18) {
          this.onsets.push({ t: now, a: sp ? sp[1] / (sp[0] + sp[1] + 1e-9) : 0.5 });
          if (this.onsets.length > 10) this.onsets.shift();
        }
        this.prevX = x;
        if (A.laugh.enabled && has(A.laugh.expr) && this.onsets.length >= 5) {
          const o = this.onsets.slice(-5);
          const span = o[4].t - o[0].t;
          if (span < 1500) {
            const iv = []; for (let i = 1; i < 5; i++) iv.push(o[i].t - o[i - 1].t);
            const m = iv.reduce((a, b) => a + b, 0) / 4, sd = Math.sqrt(iv.reduce((a, b) => a + (b - m) ** 2, 0) / 4);
            const openVowel = o.reduce((a, b) => a + b.a, 0) / 5;
            if (iv.every((v) => v > 110 && v < 360) && sd / m < 0.28 && openVowel > 0.3 && (!this.expr || this.expr.auto) && cd('laugh', 8000)) {
              this._setExpr({ id: A.laugh.expr, until: now + 2600, auto: 'laugh' }, now); this.onsets = [];
            }
          }
        }
        // bağırma: tam açık seviyenin belirgin üstü, 300 ms sürerse
        const loud = this.fastDb > s.fullDb + 4 && this.fastDb > this.slowDb + 9;
        this.shoutSince = loud ? (this.shoutSince || now) : 0;
        if (A.shout.enabled && has(A.shout.expr) && this.shoutSince && now - this.shoutSince > 300 && (!this.expr || this.expr.auto) && cd('shout', 12000)) {
          this._setExpr({ id: A.shout.expr, until: now + 2200, auto: 'shout' }, now);
        }
        // uzun sessizlik
        if (A.silence.enabled && has(A.silence.expr) && !this.talking && !this.expr && !this.act &&
            now - this.lastActivity > Math.max(10, A.silence.after) * 1000 && this.lastActivity > 0) {
          this._setExpr({ id: A.silence.expr, until: now + 1e9, auto: 'silence' }, now);
        }
      }
      // boştayken kendiliğinden aksiyon
      const I = s.idle;
      if (!this.lastActivity) this.lastActivity = now;
      if (I.enabled && !this.talking && !this.act && (!this.expr || this.expr.auto === 'silence')) {
        if (!this.nextIdle) this.nextIdle = now + rand(I.min, Math.max(I.min + 1, I.max)) * 1000;
        if (now - this.lastActivity > Math.max(5, I.after) * 1000 && now >= this.nextIdle) {
          const allowed = Array.isArray(I.actions && I.actions[ch.id]) ? I.actions[ch.id]
            : Object.values(ch.actions).filter((a) => a.idle && a.mode !== 'toggle').map((a) => a.id);
          const ok = allowed.filter((id) => ch.actions[id] && ch.actions[id].mode !== 'toggle');
          if (ok.length) this.trigger('action', pick(ok), { auto: true }, now);
          this.nextIdle = now + rand(I.min, Math.max(I.min + 1, I.max)) * 1000;
        }
      } else if (this.talking) this.nextIdle = 0;
    }
    // Mimik değişimi: eski mimik kayarak çıkar, yenisi bir göz kırpmanın ardından kayarak gelir
    _setExpr(e, now) {
      const old = this.expr;
      if (old && (!e || e.id !== old.id)) this.exprPrev = { id: old.id, t0: now };
      if (e) {
        const blink = this.s.blink.enabled && this.blinkOne && this.blinkOne.length && now - this.lastBlink > 400;
        if (blink) { this.blinkSeq = { seq: this.blinkOne.slice(), t0: now }; this.lastBlink = now; }
        const half = blink ? this.blinkOne.reduce((a, b) => a + b[1], 0) * 0.45 : 0;
        e.t0 = now + half;
        if (e.until) e.until += half;
      } else if (old) {
        // yüz normale dönerken de bir kez kırpsın
        if (this.s.blink.enabled && this.blinkOne && this.blinkOne.length) this.nextBlink = now + exprFadeHalf(this.s);
      }
      this.expr = e;
    }
    _fadeMs(expr) {
      const k = clamp(+this.s.smooth, 0, 1);
      return expr ? 1 + k * 360 : 1 + k * 90;
    }
    // Fırlatılan nesne çarptı: çarptığı yöne doğru kısa sarsılma
    hit(dir, now, strength) {
      if (this.s.throw && this.s.throw.shake === false) return;
      const amp = Math.min(1.6, (this.shake && now - this.shake.t0 < 300 ? Math.abs(this.shake.amp) * 0.6 : 0) + (strength || 1));
      this.shake = { t0: now, amp: amp * (dir < 0 ? -1 : 1) };
      this.lastActivity = now;
    }
    _shakeAt(now) {
      const k = this.shake; if (!k) return [0, 0];
      const t = (now - k.t0) / 1000;
      if (t > 0.6) { this.shake = null; return [0, 0]; }
      const env = Math.exp(-t / 0.13), osc = Math.cos(2 * Math.PI * 7.5 * t);
      return [k.amp * env * osc, k.amp * env * Math.sin(2 * Math.PI * 7.5 * t + 0.6)];
    }
    _raise(now, amp) {
      this.browAnim = { t0: now, amp, hold: rand(220, 420) };
      this.browCooldown = now + 4500;
    }
  }

  // ------------------------------------------------------------ çizici
  class Renderer {
    constructor(canvas) {
      this.c = canvas; this.g = canvas.getContext('2d', { alpha: true });
      this.ch = null; this.scale = 1; this.ox = 0; this.oy = 0; this.sig = ''; this.mirror = false; this.align = 'center';
      this._layoutBusy = null;
    }
    async setCharacter(ch) { this.ch = ch; this.sig = ''; await this.layout(true); }
    async layout(force) {
      const dpr = global.devicePixelRatio || 1;
      const W = Math.max(1, Math.round(this.c.clientWidth * dpr)), H = Math.max(1, Math.round(this.c.clientHeight * dpr));
      if (!force && W === this.c.width && H === this.c.height) return;
      this.c.width = W; this.c.height = H;
      if (!this.ch) return;
      const pad = 0.94, ch = this.ch;
      const sc = Math.min(W / ch.vw, H / ch.vh) * pad;
      this.scale = Math.round(sc * 1000) / 1000;
      const vwS = ch.vw * this.scale, vhS = ch.vh * this.scale, m = (W - vwS);
      const left = this.align === 'left' ? m * 0.03 : this.align === 'right' ? m * 0.97 : m / 2;
      this.ox = left - ch.vx * this.scale;
      this.oy = (H - vhS) / 2 - ch.vy * this.scale;
      this._layoutBusy = this.ch.prepare(this.scale);
      await this._layoutBusy; this._layoutBusy = null;
      this.sig = '';
    }
    draw(st) {
      const ch = this.ch;
      if (!ch || this._layoutBusy) return false;
      const sc = this.scale;
      const breathe = st.breathe * 0.007, bounce = st.bounce * 26 * sc;
      const browPx = st.brow;
      const sig = st.mouth + '|' + st.pick + '|' + st.viseme + '|' + st.eyes + '|' + browPx.toFixed(3) + '|' + breathe.toFixed(5) + '|' + bounce.toFixed(2) +
        '|' + this.mirror + '|' + st.expr + '|' + st.act + '|' + st.actFrame + '|' + st.actPrev + '|' + st.actMix.toFixed(2) +
        '|' + (st.hairX || 0).toFixed(2) + '|' + (st.hairY || 0).toFixed(2) + '|' + (st.gazeX || 0).toFixed(2) + '|' + (st.gazeY || 0).toFixed(2) +
        '|' + (st.shakeX || 0).toFixed(3) + '|' + (st.shakeR || 0).toFixed(3) +
        '|' + (st.exprA || 0).toFixed(2) + '|' + st.exprPrev + '|' + (st.prevA || 0).toFixed(2) + '|' + this._mouthMix(st);
      if (sig === this.sig) return false;
      this.sig = sig;
      const g = this.g, W = this.c.width, H = this.c.height;
      g.setTransform(1, 0, 0, 1, 0, 0);
      g.globalAlpha = 1;
      g.clearRect(0, 0, W, H);
      const ax = this.ox + (ch.vx + ch.vw / 2) * sc, ay = this.oy + (ch.vy + ch.vh) * sc;
      g.translate(ax + (st.shakeX || 0) * 14 * sc, ay - bounce);
      if (st.shakeR) g.rotate(st.shakeR * 0.035);
      if (this.mirror) g.scale(-1, 1);
      g.scale(1 + breathe * 0.35, 1 + breathe);
      g.translate(-ax + this.ox, -ay + this.oy);
      if (ch.format === 'frames') {
        const list = ch.framesFor(st.mouth, st.eyes, browPx > 0.5 ? 'up' : 'normal');
        list[st.pick % list.length].p.draw(g);
        return true;
      }
      const A = st.act ? ch.actions[st.act] : null;
      const actOn = A && st.actFrame >= 0;
      const showFace = !actOn || A.face;
      const expr = st.expr ? ch.expressions[st.expr] : null;
      const prevE = st.exprPrev ? ch.expressions[st.exprPrev] : null;
      // mimik tamamen görünürken normal göz/kaş katmanları çizilmez; geçişte ikisi üst üste
      const exprFull = expr && (st.exprA == null || st.exprA >= 1) && !prevE;
      const exprTalk = expr && st.talking && st.mouth > 0 && expr.talk;
      let mouthLayer = null;
      for (let li = 0; li < ch.layers.length; li++) {
        const L = ch.layers[li];
        switch (L.t) {
          case 'image': {
            if (A && li === ch.bodyIdx && (st.actFrame >= 0 || st.actPrev >= 0)) {
              // Aksiyon karesi gövdenin yerine; önceki kareden yumuşak geçiş
              const prev = st.actPrev >= 0 ? A.frames[st.actPrev].p : L.p;
              const cur = st.actFrame >= 0 ? A.frames[st.actFrame].p : L.p;
              if (st.actMix < 1) { prev.draw(g); g.globalAlpha = st.actMix; cur.draw(g); g.globalAlpha = 1; }
              else cur.draw(g);
            } else L.p && L.p.draw(g);
            break;
          }
          case 'hair': {
            // Aksiyon sırasında (gövde değişirken) saç kopyası çizilmez
            if (actOn || st.actPrev >= 0 || (Math.abs(st.hairX) < 0.02 && Math.abs(st.hairY) < 0.02)) break;
            this.drawHair(g, L, st.hairX, st.hairY);
            break;
          }
          case 'gaze': {
            if (!showFace || expr || prevE || (st.gazeX === 0 && st.gazeY === 0) || st.eyes !== 'open') break;
            this.drawGaze(g, L, st.gazeX * L.rx * sc, st.gazeY * L.ry * sc);
            break;
          }
          case 'eyes': {
            if (!showFace || exprFull || st.eyes === 'open') { if (L.open && showFace && !exprFull) L.open.draw(g); break; }
            const S = L.states;
            const p = S[st.eyes] || (st.eyes === 'squint' ? S.closed || S.half : st.eyes === 'closed' ? S.squint || S.half : st.eyes === 'half' ? S.squint || S.closed : null);
            if (p) p.draw(g); else if (L.open) L.open.draw(g);
            break;
          }
          case 'brow': {
            if (!L.p || !showFace || exprFull) { if (L.p && !exprFull) L.p.draw(g); break; }
            if (browPx <= 0.001) { L.p.draw(g); break; }
            const cx = L.cx * sc, cy = L.cy * sc;
            g.save();
            g.translate(cx, cy - L.raise * browPx * sc);
            g.rotate(L.tilt * browPx * Math.PI / 180);
            g.translate(-cx, -cy);
            L.p.draw(g);
            g.restore();
            break;
          }
          case 'brows': {
            if (exprFull) break;
            const p = browPx > 0.5 && L.up ? L.up : L.normal;
            p && p.draw(g); break;
          }
          case 'mouth': {
            mouthLayer = L;
            if (!showFace) break;
            if (exprFull || exprTalk) break; // mimik ağzı ya da konuşan ağız mimik yamasından sonra çizilir
            this.drawMouth(g, L, st);
            break;
          }
        }
      }
      // Mimik yamaları: çıkan mimik ve gelen mimik kendi saydamlıklarıyla
      if (showFace) {
        const overlay = (E, a, talkOk) => {
          if (!E || a <= 0.003) return;
          g.globalAlpha = a;
          E.face && E.face.draw(g);
          if (!(talkOk && st.talking && st.mouth > 0 && E.talk)) E.mouth && E.mouth.draw(g);
          g.globalAlpha = 1;
        };
        overlay(prevE, st.prevA == null ? 0 : st.prevA, false);
        overlay(expr, st.exprA == null ? 1 : st.exprA, true);
        // konuşurken mimik ağzı yerine konuşan ağız: mimik yamasının üstüne yeniden çiz
        if (expr && exprTalk && mouthLayer) this.drawMouth(g, mouthLayer, st);
      }
      return true;
    }
    // Ağız: şekiller arasında kısa yumuşak geçiş
    _mouthPiece(L, st) {
      if (!L) return null;
      if (st.viseme && L.visemes[st.viseme]) return L.visemes[st.viseme];
      const lv = L.levels[Math.min(st.mouth, L.levels.length - 1)];
      return lv && lv.length ? lv[st.pick % lv.length] || null : null;
    }
    _mouthMix(st) {
      const L = this.ch && this.ch.layers ? this.ch.layers.find((l) => l.t === 'mouth') : null;
      if (!L) return 1;
      const p = this._mouthPiece(L, st);
      if (p !== this.mCur) { this.mPrev = this.mCur; this.mCur = p; this.mT0 = st.t || 0; }
      const fade = st.mouthFade || 1;
      this.mMix = this.mPrev === undefined ? 1 : clamp(((st.t || 0) - this.mT0) / fade, 0, 1);
      return this.mMix.toFixed(2);
    }
    drawMouth(g, L, st) {
      const cur = this.mCur, prev = this.mPrev, m = this.mMix == null ? 1 : this.mMix;
      if (m >= 1 || prev === cur) { cur && cur.draw(g); return; }
      if (cur) { prev && prev.draw(g); g.globalAlpha = m; cur.draw(g); g.globalAlpha = 1; }
      else if (prev) { g.globalAlpha = 1 - m; prev.draw(g); g.globalAlpha = 1; }
    }
  }

  Renderer.prototype.drawHair = function (g, L, hx, hy) {
    const P = L.p; if (!P.ready || P.box.empty) return;
    const sc = this.scale, N = 28, bh = P.dh, step = bh / N;
    const root = L.rootY * sc, span = Math.max(1, L.dir === 'up' ? root - P.dy : P.dy + bh - root);
    for (let i = 0; i < N; i++) {
      const sy = i * step, yMid = P.dy + sy + step / 2;
      let w = L.dir === 'up' ? (root - yMid) / span : (yMid - root) / span;
      w = Math.pow(clamp(w, 0, 1), 1.4);
      if (w <= 0.001) { g.drawImage(P.ready, 0, sy, P.dw, step + 1, P.dx, P.dy + sy, P.dw, step + 1); continue; }
      const ox = hx * L.amount * sc * w, oy = (L.dir === 'up' ? -1 : 1) * hy * L.amount * L.lift * sc * w;
      g.drawImage(P.ready, 0, sy, P.dw, step + 1, P.dx + ox, P.dy + sy + oy, P.dw, step + 1);
    }
  };
  Renderer.prototype.drawGaze = function (g, L, dx, dy) {
    for (const e of L.eyes) {
      const S = e.socket, I = e.iris; if (!S || !I || !S.ready || !I.ready) continue;
      const w = Math.ceil(S.dw), h = Math.ceil(S.dh);
      if (!this._gz || this._gz.width < w || this._gz.height < h) {
        this._gz = new OffscreenCanvas(Math.max(w, 64), Math.max(h, 64)); this._gzg = this._gz.getContext('2d');
      }
      const o = this._gzg;
      o.globalCompositeOperation = 'copy'; o.drawImage(S.ready, 0, 0, S.dw, S.dh);
      o.globalCompositeOperation = 'source-atop';
      o.drawImage(I.ready, I.dx - S.dx + dx, I.dy - S.dy + dy, I.dw, I.dh);
      o.globalCompositeOperation = 'source-over';
      g.drawImage(this._gz, 0, 0, w, h, S.dx, S.dy, w, h);
    }
  };

  // ------------------------------------------------------------ fırlatma efektleri (ayrı tuval)
  class Throws {
    constructor(canvas) {
      this.c = canvas; this.g = canvas.getContext('2d');
      this.list = []; this.queue = []; this.sprites = new Map(); this.items = []; this.size = 1; this.dirty = false;
      this.onHit = null;
    }
    setSettings(t) {
      this.items = (t && Array.isArray(t.items)) ? t.items : [];
      this.size = clamp(+(t && t.size) || 1, 0.4, 2.5);
    }
    resize() {
      const dpr = global.devicePixelRatio || 1;
      const W = Math.max(1, Math.round(this.c.clientWidth * dpr)), H = Math.max(1, Math.round(this.c.clientHeight * dpr));
      if (W !== this.c.width || H !== this.c.height) { this.c.width = W; this.c.height = H; this.dirty = true; }
    }
    find(id) {
      const act = this.items.filter((i) => !i.off);
      if (!act.length) return null;
      if (!id || id === '*') return act[(Math.random() * act.length) | 0];
      return this.items.find((i) => i.id === id) || null;
    }
    sprite(it) {
      const key = it.image ? 'img:' + it.image : 'emoji:' + (it.emoji || '❤️');
      let sp = this.sprites.get(key);
      if (sp) return sp;
      sp = { ready: null, w: 1, h: 1 };
      this.sprites.set(key, sp);
      if (it.image) {
        const im = new Image();
        im.onload = () => { sp.ready = im; sp.w = im.naturalWidth || 1; sp.h = im.naturalHeight || 1; };
        im.src = '/throws/' + encodeURIComponent(it.image);
      } else {
        const N = 160, oc = document.createElement('canvas'); oc.width = oc.height = N;
        const o = oc.getContext('2d');
        o.textAlign = 'center'; o.textBaseline = 'middle';
        o.font = (N * 0.78) + 'px "Segoe UI Emoji","Apple Color Emoji","Noto Color Emoji",sans-serif';
        o.fillText(it.emoji || '❤️', N / 2, N / 2 + N * 0.04);
        sp.ready = oc; sp.w = sp.h = N;
      }
      return sp;
    }
    // target(): karakterin ekrandaki kutusu {x, y, w, h}
    spawn(id, opts, target, now) {
      const n = clamp(+(opts && opts.count) || 1, 1, 40);
      for (let i = 0; i < n; i++) this.queue.push({ id, at: now + (i === 0 ? 0 : i * (110 + Math.random() * 90)), target });
    }
    _launch(q, now) {
      const it = this.find(q.id); if (!it) return;
      const box = q.target(); if (!box) return;
      const W = this.c.width, H = this.c.height;
      const sz = Math.min(W, H) * 0.12 * this.size;
      const side = Math.random() < 0.5 ? -1 : 1;
      const x0 = side < 0 ? -sz : W + sz, y0 = H * (0.2 + Math.random() * 0.5);
      const tx = box.x + box.w * (0.5 + (Math.random() - 0.5) * 0.36), ty = box.y + box.h * (0.22 + Math.random() * 0.2);
      const T = 0.5 + Math.random() * 0.25, g = H * 2.4;
      const vx = (tx - x0) / T, vy = (ty - y0 - 0.5 * g * T * T) / T;
      this.list.push({ it, sp: this.sprite(it), x: x0, y: y0, vx, vy, g, t: 0, T, hit: false, rot: Math.random() * 6, vr: (Math.random() < 0.5 ? -1 : 1) * (6 + Math.random() * 6), sz, a: 1 });
    }
    update(now, dt) {
      while (this.queue.length && this.queue[0].at <= now) this._launch(this.queue.shift(), now);
      if (!this.list.length) {
        if (this.dirty) { this.g.clearRect(0, 0, this.c.width, this.c.height); this.dirty = false; }
        return this.queue.length > 0;
      }
      const H = this.c.height;
      for (const p of this.list) {
        p.t += dt; p.vy += p.g * dt; p.x += p.vx * dt; p.y += p.vy * dt; p.rot += p.vr * dt;
        if (!p.hit && p.t >= p.T) {
          p.hit = true;
          const dir = p.vx > 0 ? 1 : -1;
          if (this.onHit) this.onHit(p.it, dir);
          // sekip düş
          p.vx = -p.vx * 0.22 + dir * -40; p.vy = -Math.abs(p.vy) * 0.25 - H * 0.35; p.vr *= -1.4; p.fall = 0;
        }
        if (p.hit) { p.fall += dt; if (p.fall > 0.45) p.a = Math.max(0, p.a - dt * 2.2); }
      }
      this.list = this.list.filter((p) => p.a > 0.01 && p.y < H + p.sz * 2);
      const g = this.g;
      g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, this.c.width, this.c.height); this.dirty = true;
      for (const p of this.list) {
        if (!p.sp.ready) continue;
        const k = p.sz / Math.max(p.sp.w, p.sp.h);
        g.setTransform(1, 0, 0, 1, p.x, p.y); g.rotate(p.rot); g.globalAlpha = p.a;
        g.drawImage(p.sp.ready, -p.sp.w * k / 2, -p.sp.h * k / 2, p.sp.w * k, p.sp.h * k);
      }
      g.globalAlpha = 1; g.setTransform(1, 0, 0, 1, 0, 0);
      return true;
    }
  }
  // Karakterin tuvaldeki kutusu (fırlatma hedefi)
  Renderer.prototype.charBox = function () {
    const ch = this.ch; if (!ch) return null;
    const sc = this.scale;
    return { x: this.ox + ch.vx * sc, y: this.oy + ch.vy * sc, w: ch.vw * sc, h: ch.vh * sc };
  };

  global.Chibi = { DEFAULTS, merge, Character, Mic, Animator, Renderer, Throws, clamp, spectrumBands };
})(window);
