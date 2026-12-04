/* mimic by buto — karakter paketi işleyici (Web Worker)
 * Girdi: dinlenme karesi + rolü belirlenmiş kareler (göz, ağız, mimik, aksiyon, 2×2 sayfa)
 * Çıktı: hizalanmış yüz yamaları, aksiyon kareleri, saç katmanı, character.json
 * Ağır işler OpenCV.js (WASM) ile yapılır; ana sayfa donmaz.
 */
/* eslint-disable no-restricted-globals */
'use strict';
let cv = null;

async function loadCV() {
  if (cv) return cv;
  importScripts('/static/opencv.js');
  // Not: OpenCV.js nesnesi kendini döndüren bir 'then' içerir; await edilirse sonsuz bekler. Yoklama ile bekle.
  const t0 = Date.now();
  while (!(self.cv && self.cv.Mat)) {
    if (Date.now() - t0 > 60000) throw new Error('İşleme motoru yüklenemedi');
    await new Promise((r) => setTimeout(r, 50));
  }
  cv = self.cv;
  try { delete cv.then; } catch (e) { cv.then = undefined; }
  return cv;
}

const post = (type, data) => self.postMessage(Object.assign({ type }, data));
const progress = (p, text) => post('progress', { p, text });

// ------------------------------------------------------------------ görüntü yardımcıları
async function decode(blob) {
  const bmp = await createImageBitmap(blob);
  const c = new OffscreenCanvas(bmp.width, bmp.height);
  const g = c.getContext('2d', { willReadFrequently: true });
  g.drawImage(bmp, 0, 0);
  bmp.close && bmp.close();
  return g.getImageData(0, 0, c.width, c.height);
}
function toMat(id) { return cv.matFromImageData(id); }
async function encodePNG(mat) {
  const c = new OffscreenCanvas(mat.cols, mat.rows);
  const g = c.getContext('2d');
  const id = new ImageData(new Uint8ClampedArray(mat.data), mat.cols, mat.rows);
  g.putImageData(id, 0, 0);
  return c.convertToBlob({ type: 'image/png' });
}
function alphaBBox(mat, thr = 10) {
  const d = mat.data, w = mat.cols, h = mat.rows;
  let x0 = w, y0 = h, x1 = -1, y1 = -1;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (d[(y * w + x) * 4 + 3] > thr) {
    if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
  }
  return x1 < 0 ? null : { x: x0, y: y0, w: x1 - x0 + 1, h: y1 - y0 + 1 };
}
function hasTransparency(mat) {
  const d = mat.data; let n = 0;
  for (let i = 3; i < d.length; i += 4 * 7) if (d[i] < 250) { if (++n > 50) return true; }
  return false;
}
// Arka plan şeffaf değilse: kenarlardan taşan, köşe rengine yakın alanı şeffaflaştır
function removeBackground(mat) {
  if (hasTransparency(mat)) return;
  const w = mat.cols, h = mat.rows, d = mat.data;
  const px = (x, y) => (y * w + x) * 4;
  const corners = [px(2, 2), px(w - 3, 2), px(2, h - 3), px(w - 3, h - 3)];
  const bg = [0, 1, 2].map((k) => corners.reduce((s, i) => s + d[i + k], 0) / 4);
  const dist = (i) => Math.abs(d[i] - bg[0]) + Math.abs(d[i + 1] - bg[1]) + Math.abs(d[i + 2] - bg[2]);
  const T = 60, seen = new Uint8Array(w * h), q = new Int32Array(w * h);
  let qh = 0, qt = 0;
  const push = (x, y) => { const k = y * w + x; if (!seen[k] && dist(k * 4) < T) { seen[k] = 1; q[qt++] = k; } };
  for (let x = 0; x < w; x++) { push(x, 0); push(x, h - 1); }
  for (let y = 0; y < h; y++) { push(0, y); push(w - 1, y); }
  while (qh < qt) {
    const k = q[qh++], x = k % w, y = (k / w) | 0;
    if (x > 0) push(x - 1, y); if (x < w - 1) push(x + 1, y); if (y > 0) push(x, y - 1); if (y < h - 1) push(x, y + 1);
  }
  // yumuşak kenar
  const m = new cv.Mat(h, w, cv.CV_8UC1);
  for (let k = 0; k < w * h; k++) m.data[k] = seen[k] ? 0 : 255;
  const mb = new cv.Mat(); cv.GaussianBlur(m, mb, new cv.Size(3, 3), 0.8);
  for (let k = 0; k < w * h; k++) d[k * 4 + 3] = Math.min(d[k * 4 + 3], mb.data[k]);
  m.delete(); mb.delete();
}
function crop(mat, x, y, w, h) { const r = mat.roi(new cv.Rect(x, y, w, h)); const o = r.clone(); r.delete(); return o; }
// 2×2 sayfayı eşit dörde böl
function splitSheet(mat) {
  const w2 = Math.floor(mat.cols / 2), h2 = Math.floor(mat.rows / 2);
  return [crop(mat, 0, 0, w2, h2), crop(mat, w2, 0, w2, h2), crop(mat, 0, h2, w2, h2), crop(mat, w2, h2, w2, h2)];
}

// Gri tonlama: şeffaf alan beyaz (öznitelikler sadece karakterden)
function grayOf(mat) {
  const g = new cv.Mat(mat.rows, mat.cols, cv.CV_8UC1), d = mat.data;
  for (let i = 0, k = 0; k < g.data.length; k++, i += 4) {
    const a = d[i + 3] / 255;
    g.data[k] = Math.round((0.3 * d[i] + 0.59 * d[i + 1] + 0.11 * d[i + 2]) * a + 255 * (1 - a));
  }
  return g;
}

// ------------------------------------------------------------------ hizalama
function detect(gray, scale) {
  const s = new cv.Mat(); cv.resize(gray, s, new cv.Size(0, 0), scale, scale, cv.INTER_AREA);
  const det = new cv.AKAZE();
  const kp = new cv.KeyPointVector(), des = new cv.Mat(), none = new cv.Mat();
  det.detectAndCompute(s, none, kp, des);
  const pts = [];
  for (let i = 0; i < kp.size(); i++) { const p = kp.get(i).pt; pts.push([p.x / scale, p.y / scale]); }
  s.delete(); det.delete(); kp.delete(); none.delete();
  return { pts, des };
}
// İki noktadan benzerlik dönüşümü (ölçek+dönme+öteleme), RANSAC + en küçük kareler
function fitSimilarity(P, Q) {
  const n = P.length;
  const lsq = (idx) => {
    let px = 0, py = 0, qx = 0, qy = 0;
    for (const i of idx) { px += P[i][0]; py += P[i][1]; qx += Q[i][0]; qy += Q[i][1]; }
    px /= idx.length; py /= idx.length; qx /= idx.length; qy /= idx.length;
    let sa = 0, sb = 0, sp = 0;
    for (const i of idx) {
      const ax = P[i][0] - px, ay = P[i][1] - py, bx = Q[i][0] - qx, by = Q[i][1] - qy;
      sa += bx * ax + by * ay; sb += by * ax - bx * ay; sp += ax * ax + ay * ay;
    }
    const a = sa / sp, b = sb / sp;
    return [a, -b, qx - (a * px - b * py), b, a, qy - (b * px + a * py)];
  };
  const err = (M, i) => {
    const x = M[0] * P[i][0] + M[1] * P[i][1] + M[2], y = M[3] * P[i][0] + M[4] * P[i][1] + M[5];
    return Math.hypot(x - Q[i][0], y - Q[i][1]);
  };
  let best = null, bestIn = [];
  for (let it = 0; it < 600 && n >= 2; it++) {
    const i = (Math.random() * n) | 0, j = (Math.random() * n) | 0; if (i === j) continue;
    const M = lsq([i, j]);
    const s = Math.hypot(M[0], M[3]); if (s < 0.25 || s > 4) continue;
    const inl = []; for (let k = 0; k < n; k++) if (err(M, k) < 4) inl.push(k);
    if (inl.length > bestIn.length) { bestIn = inl; best = M; }
  }
  if (!best || bestIn.length < 8) return null;
  let M = lsq(bestIn);
  const inl2 = []; for (let k = 0; k < n; k++) if (err(M, k) < 3) inl2.push(k);
  if (inl2.length >= 8) M = lsq(inl2);
  return { M, inliers: inl2.length };
}
function matchAndFit(A, B) { // A: kare, B: dinlenme → kareyi dinlenmeye taşıyan M
  if (A.des.rows < 8 || B.des.rows < 8) return null;
  const bf = new cv.BFMatcher(cv.NORM_HAMMING, false);
  const mm = new cv.DMatchVectorVector();
  bf.knnMatch(A.des, B.des, mm, 2);
  const P = [], Q = [];
  for (let i = 0; i < mm.size(); i++) {
    const v = mm.get(i);
    if (v.size() >= 2) { const m0 = v.get(0), m1 = v.get(1); if (m0.distance < 0.8 * m1.distance) { P.push(A.pts[m0.queryIdx]); Q.push(B.pts[m0.trainIdx]); } }
    v.delete && v.delete();
  }
  bf.delete(); mm.delete();
  return fitSimilarity(P, Q);
}
// Yedek: saydamlık kutularından ölçek+öteleme
function bboxFit(a, b) {
  const s = b.h / a.h;
  return [s, 0, b.x + b.w / 2 - s * (a.x + a.w / 2), 0, s, b.y - s * a.y];
}
function warp(mat, M, w, h) {
  const out = new cv.Mat(), T = cv.matFromArray(2, 3, cv.CV_64F, M);
  cv.warpAffine(mat, out, T, new cv.Size(w, h), cv.INTER_LINEAR, cv.BORDER_CONSTANT, new cv.Scalar(0, 0, 0, 0));
  T.delete(); return out;
}
// Yüz bölgesinde ince ayar (ECC). Başarısızsa kareyi olduğu gibi döndürür.
function eccRefine(restGray, mat, box) {
  try {
    const g = grayOf(mat);
    const t = crop(restGray, box.x, box.y, box.w, box.h), s = crop(g, box.x, box.y, box.w, box.h);
    const tf = new cv.Mat(), sf = new cv.Mat();
    t.convertTo(tf, cv.CV_32F); s.convertTo(sf, cv.CV_32F);
    cv.GaussianBlur(tf, tf, new cv.Size(0, 0), 1.5); cv.GaussianBlur(sf, sf, new cv.Size(0, 0), 1.5);
    const Wm = cv.Mat.eye(2, 3, cv.CV_32F);
    const crit = new cv.TermCriteria(cv.TermCriteria_EPS + cv.TermCriteria_COUNT, 120, 1e-5);
    const mask = new cv.Mat();
    cv.findTransformECC(tf, sf, Wm, cv.MOTION_AFFINE, crit, mask, 3);
    const w = Array.from(Wm.data32F);
    [g, t, s, tf, sf, Wm, mask].forEach((m) => m.delete());
    // Wm: şablon → kaynak (kırpma koordinatlarında). Tam görüntü için ters eşleme.
    const a = w[0], b = w[1], c = w[2], d = w[3], e = w[4], f = w[5];
    if (Math.abs(a - 1) > 0.15 || Math.abs(e - 1) > 0.15 || Math.abs(c) > box.w * 0.15 || Math.abs(f) > box.h * 0.15) return mat;
    const M = [a, b, c + box.x - (a * box.x + b * box.y), d, e, f + box.y - (d * box.x + e * box.y)];
    const out = new cv.Mat(), T = cv.matFromArray(2, 3, cv.CV_64F, M);
    cv.warpAffine(mat, out, T, new cv.Size(mat.cols, mat.rows), cv.INTER_LINEAR | cv.WARP_INVERSE_MAP, cv.BORDER_CONSTANT, new cv.Scalar(0, 0, 0, 0));
    T.delete(); mat.delete();
    return out;
  } catch (e) { return mat; }
}

// ------------------------------------------------------------------ fark ve maskeler
function blurDiff(a, b) { // ağırlıklı RGB farkı (0-255), bulanıklaştırılmış
  const ab = new cv.Mat(), bb = new cv.Mat();
  cv.GaussianBlur(a, ab, new cv.Size(0, 0), 2); cv.GaussianBlur(b, bb, new cv.Size(0, 0), 2);
  const out = new cv.Mat(a.rows, a.cols, cv.CV_8UC1);
  const A = ab.data, B = bb.data, O = out.data;
  for (let k = 0, i = 0; k < O.length; k++, i += 4) {
    const aa = A[i + 3] / 255, ba = B[i + 3] / 255;
    const dr = Math.abs(A[i] * aa - B[i] * ba), dg = Math.abs(A[i + 1] * aa - B[i + 1] * ba), db = Math.abs(A[i + 2] * aa - B[i + 2] * ba);
    O[k] = Math.min(255, Math.max(dr, dg, db, Math.abs(A[i + 3] - B[i + 3])));
  }
  ab.delete(); bb.delete(); return out;
}
function morph(m, op, k) {
  const ker = cv.getStructuringElement(cv.MORPH_ELLIPSE, new cv.Size(k, k));
  const o = new cv.Mat(); cv.morphologyEx(m, o, op, ker); ker.delete(); m.delete(); return o;
}
function fillBig(m, minArea) { // dış konturları doldur, küçükleri at
  const cs = new cv.MatVector(), hi = new cv.Mat();
  cv.findContours(m, cs, hi, cv.RETR_EXTERNAL, cv.CHAIN_APPROX_SIMPLE);
  const out = cv.Mat.zeros(m.rows, m.cols, cv.CV_8UC1);
  for (let i = 0; i < cs.size(); i++) { const c = cs.get(i); if (cv.contourArea(c) >= minArea) cv.drawContours(out, cs, i, new cv.Scalar(255), -1); c.delete(); }
  cs.delete(); hi.delete(); m.delete(); return out;
}
function bboxOfMask(m) {
  const d = m.data, w = m.cols, h = m.rows; let x0 = w, y0 = h, x1 = -1, y1 = -1;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (d[y * w + x]) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
  return x1 < 0 ? null : { x: x0, y: y0, w: x1 - x0 + 1, h: y1 - y0 + 1 };
}
function skinMask(rest) {
  const m = new cv.Mat(rest.rows, rest.cols, cv.CV_8UC1), d = rest.data;
  for (let k = 0, i = 0; k < m.data.length; k++, i += 4) {
    const r = d[i], g = d[i + 1], b = d[i + 2], lum = 0.3 * r + 0.59 * g + 0.11 * b;
    m.data[k] = (d[i + 3] > 200 && lum > 140 && r > b + 25 && r >= g) ? 255 : 0;
  }
  const o = new cv.Mat(), ker = cv.Mat.ones(5, 5, cv.CV_8U); cv.dilate(m, o, ker); ker.delete(); m.delete(); return o;
}
// Yama: kareden yalnızca değişen yer (ten bölgesinde ince, diğer yerde belirgin değişim)
function makePatch(rest, al, roi, skin, opts) {
  opts = Object.assign({ thr: 14, blob: 40, grow: 5, feather: 3, close: 21 }, opts || {});
  const d = blurDiff(al, rest), w = rest.cols, h = rest.rows;
  const sk = new cv.Mat(h, w, cv.CV_8UC1), bl = new cv.Mat(h, w, cv.CV_8UC1);
  for (let k = 0; k < sk.data.length; k++) {
    const r = roi[k] > 127;
    sk.data[k] = r && skin.data[k] && d.data[k] > opts.thr ? 255 : 0;
    bl.data[k] = r && d.data[k] > opts.blob ? 255 : 0;
  }
  d.delete();
  const blo = morph(bl, cv.MORPH_OPEN, 9);
  const m = new cv.Mat(); cv.bitwise_or(sk, blo, m); sk.delete(); blo.delete();
  let m2 = morph(m, cv.MORPH_OPEN, 3);
  m2 = morph(m2, cv.MORPH_CLOSE, opts.close);
  m2 = fillBig(m2, 120);
  const dil = new cv.Mat(), ker = cv.getStructuringElement(cv.MORPH_ELLIPSE, new cv.Size(opts.grow * 2 + 1, opts.grow * 2 + 1));
  cv.dilate(m2, dil, ker); ker.delete(); m2.delete();
  const f = new cv.Mat(); cv.GaussianBlur(dil, f, new cv.Size(0, 0), opts.feather); dil.delete();
  // renk eşitleme: kenar halkasında ortalama fark
  const out = new cv.Mat(h, w, cv.CV_8UC4), A = al.data, R = rest.data, O = out.data, F = f.data;
  let sr = 0, sg = 0, sb = 0, n = 0;
  for (let k = 0, i = 0; k < F.length; k++, i += 4) {
    const a = (F[k] / 255) * (roi[k] / 255);
    if (a > 0.05 && a < 0.7 && A[i + 3] > 200 && R[i + 3] > 200 && skin.data[k]) { sr += R[i] - A[i]; sg += R[i + 1] - A[i + 1]; sb += R[i + 2] - A[i + 2]; n++; }
  }
  const cl = (v) => Math.max(-10, Math.min(10, v));
  const or = n > 50 ? cl(sr / n) : 0, og = n > 50 ? cl(sg / n) : 0, ob = n > 50 ? cl(sb / n) : 0;
  let any = false;
  for (let k = 0, i = 0; k < F.length; k++, i += 4) {
    const a = Math.min(1, (F[k] / 255) * 1.25) * (roi[k] / 255);
    const al8 = Math.round(Math.min(a * 255, A[i + 3]));
    if (al8 < 1) { O[i] = O[i + 1] = O[i + 2] = O[i + 3] = 0; continue; }
    any = true;
    const c8 = (v) => (v < 0 ? 0 : v > 255 ? 255 : v);
    O[i] = c8(A[i] + or); O[i + 1] = c8(A[i + 1] + og); O[i + 2] = c8(A[i + 2] + ob); O[i + 3] = al8;
  }
  f.delete();
  return any ? out : (out.delete(), null);
}
function ellipseMask(w, h, cx, cy, rx, ry) {
  const m = new Uint8Array(w * h);
  for (let y = Math.max(0, Math.floor(cy - ry)); y < Math.min(h, cy + ry); y++) for (let x = Math.max(0, Math.floor(cx - rx)); x < Math.min(w, cx + rx); x++) {
    const v = 1 - ((x - cx) / rx) ** 2 - ((y - cy) / ry) ** 2;
    if (v > 0) m[y * w + x] = Math.min(255, v * 4 * 255);
  }
  return m;
}
function maskFromMat(m) { return Uint8Array.from(m.data); }

// ------------------------------------------------------------------ ana işlem
const SHEETS = {
  'sheet:eyes': ['eye:half', 'eye:squint', 'eye:closed', 'eye:wink'],
  'sheet:mouth1': ['mouth:A', 'mouth:E', 'mouth:O', 'mouth:U'],
  'sheet:mouth2': ['mouth:MBP', 'mouth:FV', 'mouth:L', 'mouth:I'],
  'sheet:expr1': ['expr:kizgin', 'expr:uzgun', 'expr:neseli', 'expr:saskin'],
  'sheet:expr2': ['expr:utangac', 'expr:supheci', 'expr:sikkin', 'expr:endiseli'],
  'sheet:action': ['action:el#1', 'action:el#2', 'action:el#3', 'action:el#4'],
};
const EXPR_NAMES = { kizgin: 'Kızgın', uzgun: 'Üzgün', neseli: 'Neşeli', saskin: 'Şaşkın', utangac: 'Utangaç', supheci: 'Şüpheci', sikkin: 'Sıkkın', endiseli: 'Endişeli', mutlu: 'Mutlu' };

async function run(job) {
  await loadCV();
  progress(2, 'Görseller okunuyor');
  const out = []; // {name, blob}
  const restMat = toMat(await decode(job.rest));
  removeBackground(restMat);
  const W = restMat.cols, H = restMat.rows;
  const restBox = alphaBBox(restMat);
  if (!restBox) throw new Error('Dinlenme karesi boş görünüyor');
  const restGray = grayOf(restMat);
  const sc = Math.min(1, 900 / Math.max(W, H));
  const restF = detect(restGray, sc);

  // Kareleri (sayfaları bölerek) listele
  const items = [];
  for (const it of job.items) {
    if (it.role === 'skip' || it.role === 'rest') continue;
    if (SHEETS[it.role]) items.push({ sheet: true, file: it.file, roles: SHEETS[it.role], name: it.name });
    else items.push({ file: it.file, role: it.role, dur: it.dur, name: it.name, order: it.order || 0, action: it.action, actionName: it.actionName, label: it.label });
  }
  // Çözülmüş ve hizalanmış kare listesi
  const frames = [];
  let done = 0; const total = items.reduce((s, i) => s + (i.sheet ? 4 : 1), 0) || 1;
  for (const it of items) {
    const src = toMat(await decode(it.file));
    removeBackground(src);
    const parts = it.sheet ? splitSheet(src).map((m, i) => ({ mat: m, role: it.roles[i], name: it.name + '#' + (i + 1) })) : [{ mat: src, role: it.role, name: it.name }];
    if (it.sheet) src.delete();
    for (const p of parts) {
      const g = grayOf(p.mat);
      const F = detect(g, sc * (Math.max(W, H) / Math.max(p.mat.cols, p.mat.rows)));
      let fit = matchAndFit(F, restF);
      F.des.delete(); g.delete();
      let M = fit && fit.inliers >= 10 ? fit.M : null;
      if (!M) { const bb = alphaBBox(p.mat); M = bb ? bboxFit(bb, restBox) : [1, 0, 0, 0, 1, 0]; }
      const al = warp(p.mat, M, W, H); p.mat.delete();
      let role = p.role, action = it.action, actionName = it.actionName, order = it.order || 0;
      if (role.startsWith('action:') && role.includes('#')) { action = role.slice(7, role.indexOf('#')); actionName = 'El hareketi'; order = +role.split('#')[1]; role = 'action'; }
      if (role.startsWith('action:')) { action = action || role.slice(7); role = 'action'; }
      frames.push({ mat: al, role, dur: it.dur, name: p.name, action, actionName, order, label: it.label, inl: fit ? fit.inliers : 0 });
      done++; progress(5 + 45 * done / total, 'Hizalanıyor: ' + p.name);
    }
  }

  // ---- önce kaba yüz kutusunda ince hizalama (saç/kontur farkları bölge seçimini bozmasın)
  const rough = { x: Math.round(restBox.x + restBox.w * 0.1), y: Math.round(restBox.y + restBox.h * 0.25) };
  rough.w = Math.round(restBox.w * 0.8); rough.h = Math.round(restBox.h * 0.5);
  {
    const ff = frames.filter((f) => /^(eye|mouth|expr):/.test(f.role)); let n = 0;
    for (const f of ff) { f.mat = eccRefine(restGray, f.mat, rough); progress(26 + 24 * (++n) / Math.max(1, ff.length), 'Yüz hizalanıyor: ' + f.name); }
  }
  // ---- yüz bölgelerini veriden bul: göz karelerinde değişip ağız karelerinde değişmeyen yer
  progress(52, 'Yüz bölgesi bulunuyor');
  const eyeF = frames.filter((f) => f.role.startsWith('eye:')), mouthF = frames.filter((f) => f.role.startsWith('mouth:'));
  const exprF = frames.filter((f) => f.role.startsWith('expr:'));
  const count = (list) => {
    const c = new Uint16Array(W * H);
    for (const f of list) { const d = blurDiff(f.mat, restMat); for (let k = 0; k < c.length; k++) if (d.data[k] > 40) c[k]++; d.delete(); }
    return c;
  };
  const ce = count(eyeF), cm = count(mouthF);
  const ne = Math.max(1, eyeF.length), nm = Math.max(1, mouthF.length);
  const inRough = (k) => { const x = k % W, y = (k / W) | 0; return x >= rough.x && x < rough.x + rough.w && y >= rough.y - restBox.h * 0.08 && y < rough.y + rough.h; };
  const regionMask = (a, na, b, nb, nKeep, filter) => {
    const m = new cv.Mat(H, W, cv.CV_8UC1);
    for (let k = 0; k < W * H; k++) m.data[k] = (inRough(k) && a[k] >= Math.max(1, na * 0.5) && b[k] < Math.max(1, nb * 0.5)) ? 255 : 0;
    // ince kontur kaymalarını (gözlük, yüz hattı, saç) at; yalnızca dolu değişim alanları kalsın
    const k = Math.max(5, Math.round(unit * 0.9)) | 1;
    let o = morph(m, cv.MORPH_OPEN, k); o = morph(o, cv.MORPH_CLOSE, Math.round(unit * 2.5) | 1);
    return keepBest(o, a, nKeep, filter);
  };
  // bileşenleri tutarlılık puanına göre seç (alan × ortalama sayım)
  function keepBest(m, score, n, filter) {
    const lab = new cv.Mat(), st = new cv.Mat(), ce2 = new cv.Mat();
    const k = cv.connectedComponentsWithStats(m, lab, st, ce2, 8, cv.CV_32S);
    const sc = new Float64Array(k);
    for (let i = 0; i < W * H; i++) { const l = lab.data32S[i]; if (l) sc[l] += score[i]; }
    const list = [];
    for (let i = 1; i < k; i++) {
      const area = st.intAt(i, cv.CC_STAT_AREA); if (area < 80) continue;
      const cy = ce2.doubleAt(i, 1), cx = ce2.doubleAt(i, 0);
      if (filter && !filter(cx, cy)) continue;
      list.push([sc[i], i]);
    }
    list.sort((a, b) => b[0] - a[0]);
    const keep = new Set(list.slice(0, n).filter((x) => x[0] > list[0][0] * 0.2).map((x) => x[1]));
    const o = cv.Mat.zeros(H, W, cv.CV_8UC1);
    for (let i = 0; i < W * H; i++) if (keep.has(lab.data32S[i])) o.data[i] = 255;
    lab.delete(); st.delete(); ce2.delete(); m.delete(); return o;
  }
  function keepLargest(m, n) {
    const lab = new cv.Mat(), st = new cv.Mat(), ce2 = new cv.Mat();
    const k = cv.connectedComponentsWithStats(m, lab, st, ce2, 8, cv.CV_32S);
    const areas = []; for (let i = 1; i < k; i++) areas.push([st.intAt(i, cv.CC_STAT_AREA), i]);
    areas.sort((a, b) => b[0] - a[0]);
    const keep = new Set(areas.slice(0, n).filter((a) => a[0] > 150).map((a) => a[1]));
    const o = cv.Mat.zeros(H, W, cv.CV_8UC1);
    for (let i = 0; i < W * H; i++) if (keep.has(lab.data32S[i])) o.data[i] = 255;
    lab.delete(); st.delete(); ce2.delete(); m.delete(); return o;
  }
  const grow = (m, r) => { const o = new cv.Mat(), k = cv.getStructuringElement(cv.MORPH_ELLIPSE, new cv.Size(2 * r + 1, 2 * r + 1)); cv.dilate(m, o, k); k.delete(); return o; };
  const unit = Math.max(restBox.w, restBox.h) / 100; // karakter boyutuna göre ölçü
  const files = {};
  let eyeBox = null, mouthBox = null, EYE = null, MOUTH = null;
  if (eyeF.length) { const m = regionMask(ce, ne, cm, nm, 2, (cx, cy) => cy < rough.y + rough.h * 0.6); eyeBox = bboxOfMask(m); const g2 = grow(m, Math.round(unit * 3)); EYE = feather(g2, unit * 1.2); g2.delete(); m.delete(); }
  if (job.debug) {
    const dbg = new cv.Mat(H, W, cv.CV_8UC4);
    for (let k = 0, i = 0; k < W * H; k++, i += 4) { dbg.data[i] = Math.min(255, ce[k] * 255 / ne); dbg.data[i + 1] = Math.min(255, cm[k] * 255 / nm); dbg.data[i + 2] = 0; dbg.data[i + 3] = 255; }
    files['debug_counts.png'] = await encodePNG(dbg); dbg.delete();
  }
  if (mouthF.length) { const m = regionMask(cm, nm, ce, ne, 2, (cx, cy) => !eyeBox || cy > eyeBox.y + eyeBox.h * 0.8); mouthBox = bboxOfMask(m); const g2 = grow(m, Math.round(unit * 2.5)); MOUTH = feather(g2, unit * 1.0); g2.delete(); m.delete(); }
  // Düzenleme: karakterin mevcut parçalarından gelen göz/ağız kutuları (yeni karelerden bulunamayanlar için)
  const HINT = job.hint || {};
  const rectMask = (b, gr, fe) => {
    const m = cv.Mat.zeros(H, W, cv.CV_8UC1);
    cv.rectangle(m, new cv.Point(Math.round(b.x), Math.round(b.y)), new cv.Point(Math.round(b.x + b.w), Math.round(b.y + b.h)), new cv.Scalar(255), -1);
    const g2 = grow(m, Math.max(1, Math.round(gr))); m.delete(); const r = feather(g2, fe); g2.delete(); return r;
  };
  if (!eyeBox && HINT.eye) { eyeBox = HINT.eye; EYE = rectMask(HINT.eye, unit * 1.5, unit * 1.2); }
  if (!mouthBox && HINT.mouth) { mouthBox = HINT.mouth; MOUTH = rectMask(HINT.mouth, unit * 1.5, unit); }
  function feather(m, s) { const o = new cv.Mat(); cv.GaussianBlur(m, o, new cv.Size(0, 0), Math.max(1, s)); const r = maskFromMat(o); o.delete(); return r; }
  // Yüz kutusu (ECC ve mimik bölgesi)
  let face = null;
  const boxes = [eyeBox, mouthBox].filter(Boolean);
  if (boxes.length) {
    const x0 = Math.min(...boxes.map((b) => b.x)), y0 = Math.min(...boxes.map((b) => b.y));
    const x1 = Math.max(...boxes.map((b) => b.x + b.w)), y1 = Math.max(...boxes.map((b) => b.y + b.h));
    const mx = (x1 - x0) * 0.25 + unit * 4, my = (y1 - y0) * 0.3 + unit * 4;
    face = { x: Math.max(0, Math.round(x0 - mx)), y: Math.max(0, Math.round(y0 - my)) };
    face.w = Math.min(W, Math.round(x1 + mx)) - face.x; face.h = Math.min(H, Math.round(y1 + my)) - face.y;
  } else if (exprF.length) {
    face = { x: restBox.x + restBox.w * 0.2 | 0, y: restBox.y + restBox.h * 0.25 | 0, w: restBox.w * 0.6 | 0, h: restBox.h * 0.45 | 0 };
  }
  const EXPR = face ? ellipseMask(W, H, face.x + face.w / 2, face.y + face.h / 2, face.w * 0.62, face.h * 0.62) : null;
  if (EXPR && EYE) for (let k = 0; k < EXPR.length; k++) EXPR[k] = Math.max(EXPR[k], EYE[k]);
  const EXPR_NM = EXPR ? Uint8Array.from(EXPR, (v, k) => MOUTH ? Math.round(v * (1 - Math.min(1, MOUTH[k] / 255 * 1.5))) : v) : null;
  const MOUTH_FOR_EXPR = MOUTH;

  // ---- yamalar
  const skin = skinMask(restMat);
  const cfg = { name: job.name, format: 'layers', thumbnail: 'thumb.png', layers: [{ type: 'image', file: 'body.png' }] };
  const save = async (name, mat) => { files[name] = await encodePNG(mat); };
  const faceFrames = frames.filter((f) => /^(eye|mouth|expr):/.test(f.role));
  let fi = 0;
  const eyeStates = {}, visemes = {}, expressions = {};
  for (const f of faceFrames) {
    fi++; progress(55 + 30 * fi / Math.max(1, faceFrames.length), 'Yama çıkarılıyor: ' + f.name);
    if (face && f.role.startsWith('expr:')) f.mat = eccRefine(restGray, f.mat, face);
    if (f.role.startsWith('eye:') && EYE) {
      const p = makePatch(restMat, f.mat, EYE, skin); if (p) { const st = f.role.slice(4); await save(`eyes_${st}.png`, p); eyeStates[st] = `eyes_${st}.png`; p.delete(); }
    } else if (f.role.startsWith('mouth:') && MOUTH) {
      const p = makePatch(restMat, f.mat, MOUTH, skin, { thr: 12 }); if (p) { const v = f.role.slice(6); await save(`mouth_${v}.png`, p); visemes[v] = `mouth_${v}.png`; p.delete(); }
    } else if (f.role.startsWith('expr:') && EXPR_NM) {
      const id = f.role.slice(5);
      const p = makePatch(restMat, f.mat, EXPR_NM, skin);
      const pm = MOUTH_FOR_EXPR ? makePatch(restMat, f.mat, MOUTH_FOR_EXPR, skin, { thr: 12 }) : null;
      if (p || pm) {
        const e = { name: f.label || EXPR_NAMES[id] || prettify(id) };
        if (p) { await save(`expr_${id}.png`, p); e.face = `expr_${id}.png`; p.delete(); }
        if (pm) { await save(`expr_${id}_mouth.png`, pm); e.mouth = `expr_${id}_mouth.png`; pm.delete(); }
        expressions[id] = e;
      }
    }
  }

  // ---- saç katmanı (sezgisel; sihirbazda kapatılabilir)
  progress(86, 'Saç katmanı ayrılıyor');
  let hair = null;
  if (job.hair !== false && eyeBox) hair = await hairLayer(restMat, skin, eyeBox, face, unit, (n, m) => save(n, m));

  // ---- aksiyonlar
  progress(90, 'Aksiyonlar hazırlanıyor');
  const actions = {};
  const actFrames = frames.filter((f) => f.role === 'action');
  const restBottom = restBox.y + restBox.h;
  const groups = {};
  for (const f of actFrames) (groups[f.action] = groups[f.action] || { name: f.actionName || prettify(f.action), list: [] }).list.push(f);
  for (const [id, g] of Object.entries(groups)) {
    g.list.sort((a, b) => a.order - b.order || a.name.localeCompare(b.name));
    const fr = [];
    let i = 0;
    for (const f of g.list) {
      i++;
      // gövde dinlenme karesinden aşağı taşıyorsa alt kenarı yumuşat
      const d = f.mat.data, fade = unit * 6;
      for (let y = Math.max(0, Math.floor(restBottom - fade)); y < H; y++) {
        const a = Math.max(0, Math.min(1, (restBottom + 2 - y) / fade));
        if (a >= 1) continue;
        for (let x = 0; x < W; x++) { const k = (y * W + x) * 4 + 3; d[k] = d[k] * a; }
      }
      const n = `act_${id}_${i}.png`; await save(n, f.mat); fr.push([n, f.dur || 150]);
    }
    actions[id] = { name: g.name, mode: 'play', crossfade: 80, face: false, idle: true, frames: fr };
  }

  // ---- gövde, küçük resim, json
  progress(95, 'Kaydediliyor');
  await save('body.png', restMat);
  {
    const s = Math.max(restBox.w, restBox.h), cx = restBox.x + restBox.w / 2, cy = restBox.y + restBox.h / 2;
    const c = new OffscreenCanvas(256, 256), g = c.getContext('2d');
    const full = new OffscreenCanvas(W, H); full.getContext('2d').putImageData(new ImageData(new Uint8ClampedArray(restMat.data), W, H), 0, 0);
    g.drawImage(full, cx - s / 2, cy - s / 2, s, s, 0, 0, 256, 256);
    files['thumb.png'] = await c.convertToBlob({ type: 'image/png' });
  }
  if (hair) cfg.layers.push(hair);
  if (Object.keys(eyeStates).length) cfg.layers.push({ type: 'eyes', states: eyeStates });
  if (Object.keys(visemes).length) {
    const v = (k) => visemes[k] ? [visemes[k]] : [];
    cfg.layers.push({ type: 'mouth', levels: [[], [].concat(v('I'), v('U')), [].concat(v('E'), v('L'), v('O')), [].concat(v('A'))].map((l, i) => (i > 0 && !l.length ? Object.values(visemes).slice(0, 1) : l)), visemes });
  }
  const seq = [['half', 70], ['squint', 60], ['closed', 80], ['squint', 60], ['half', 70]].filter((s) => eyeStates[s[0]]);
  if (seq.length) cfg.blink = { sequence: seq };
  if (eyeStates.wink) (cfg.blink = cfg.blink || {}).wink = { state: 'wink', hold: 330 };
  if (Object.keys(expressions).length) cfg.expressions = expressions;
  if (Object.keys(actions).length) cfg.actions = actions;
  const pad = unit * 3;
  cfg.view = [Math.max(0, Math.round(restBox.x - pad)), Math.max(0, Math.round(restBox.y - pad)), Math.round(Math.min(W, restBox.w + pad * 2)), Math.round(Math.min(H, restBox.h + pad * 2))];
  cfg.imported = { date: new Date().toISOString(), frames: frames.length };

  // temizlik
  frames.forEach((f) => f.mat.delete()); restMat.delete(); restGray.delete(); restF.des.delete(); skin.delete();
  progress(100, 'Bitti');
  return { files, cfg, report: { eyes: Object.keys(eyeStates), visemes: Object.keys(visemes), expressions: Object.keys(expressions), actions: Object.keys(actions), hair: !!hair, weak: frames.filter((f) => f.inl < 10).map((f) => f.name) } };
}

function prettify(s) {
  const t = String(s).replace(/^\d+[_\s-]*/, '').replace(/[_-]+/g, ' ').trim();
  return t.charAt(0).toLocaleUpperCase('tr') + t.slice(1);
}

// Saç: alnın hemen üstündeki bantta tenden olmayan baskın renk; bu renge yakın,
// üst banda bağlı büyük bölgeler. Yüz ve gözler hariç.
async function hairLayer(rest, skin, eyeBox, face, unit, save) {
  const W = rest.cols, H = rest.rows, d = rest.data;
  const by0 = Math.max(0, Math.round(eyeBox.y - unit * 12)), by1 = Math.round(eyeBox.y);
  const samples = [];
  for (let y = by0; y < by1; y++) for (let x = eyeBox.x; x < eyeBox.x + eyeBox.w; x += 2) {
    const k = y * W + x, i = k * 4;
    if (d[i + 3] > 200 && !skin.data[k]) samples.push([d[i], d[i + 1], d[i + 2]]);
  }
  if (samples.length < 50) return null;
  // renkli (kahverengi/kızıl/sarı) saç mı, nötr (siyah/gri) saç mı?
  const chroma = (p) => Math.max(p[0], p[1], p[2]) - Math.min(p[0], p[1], p[2]);
  const colored = samples.filter((p) => chroma(p) > 30 && (p[0] + p[1] + p[2]) > 120);
  const useColor = colored.length > samples.length * 0.3;
  const base = useColor ? colored : samples;
  const med = [0, 1, 2].map((c) => base.map((s) => s[c]).sort((a, b) => a - b)[base.length >> 1]);
  const medLum = 0.3 * med[0] + 0.59 * med[1] + 0.11 * med[2];
  const m = new cv.Mat(H, W, cv.CV_8UC1);
  const fx0 = face ? face.x + face.w * 0.12 : 0, fx1 = face ? face.x + face.w * 0.88 : 0, fy0 = face ? eyeBox.y - unit * 2 : 0, fy1 = face ? face.y + face.h : 0;
  for (let k = 0, i = 0; k < m.data.length; k++, i += 4) {
    const x = k % W, y = (k / W) | 0;
    const inFace = face && x > fx0 && x < fx1 && y > fy0 && y < fy1;
    const dist = Math.abs(d[i] - med[0]) + Math.abs(d[i + 1] - med[1]) + Math.abs(d[i + 2] - med[2]);
    const lum = 0.3 * d[i] + 0.59 * d[i + 1] + 0.11 * d[i + 2];
    const ch = Math.max(d[i], d[i + 1], d[i + 2]) - Math.min(d[i], d[i + 1], d[i + 2]);
    m.data[k] = d[i + 3] > 40 && !skin.data[k] && !inFace && (useColor ? (ch > 22 && dist < 120 && Math.abs(lum - medLum) < 60) : (dist < 75 && Math.abs(lum - medLum) < 40)) ? 255 : 0;
  }
  let mm = morph(m, cv.MORPH_OPEN, 7);
  mm = morph(mm, cv.MORPH_CLOSE, 9);
  // üst banda (alın üstü) dokunan bileşenler
  const lab = new cv.Mat(), st = new cv.Mat(), ce = new cv.Mat();
  const n = cv.connectedComponentsWithStats(mm, lab, st, ce, 8, cv.CV_32S);
  const keep = new Set();
  for (let i = 1; i < n; i++) {
    const top = st.intAt(i, cv.CC_STAT_TOP), area = st.intAt(i, cv.CC_STAT_AREA);
    if (area > unit * unit * 6 && top < by1) keep.add(i);
  }
  let maxY = 0; const out = new cv.Mat(H, W, cv.CV_8UC4); out.data.fill(0);
  let px = 0;
  const mk = new cv.Mat(H, W, cv.CV_8UC1);
  for (let k = 0; k < W * H; k++) mk.data[k] = keep.has(lab.data32S[k]) ? 255 : 0;
  const fm = new cv.Mat(); cv.GaussianBlur(mk, fm, new cv.Size(0, 0), 1.1);
  for (let k = 0, i = 0; k < W * H; k++, i += 4) {
    const a = fm.data[k]; if (!a) continue;
    out.data[i] = d[i]; out.data[i + 1] = d[i + 1]; out.data[i + 2] = d[i + 2]; out.data[i + 3] = Math.min(d[i + 3], a);
    px++; const y = (k / W) | 0; if (y > maxY) maxY = y;
  }
  [lab, st, ce, mm, mk, fm].forEach((x) => x.delete());
  if (px < unit * unit * 30) { out.delete(); return null; }
  await save('hair.png', out); out.delete();
  const long = maxY > eyeBox.y + eyeBox.h + unit * 25;
  return long ? { type: 'hair', file: 'hair.png', dir: 'down', rootY: Math.round(eyeBox.y), amount: Math.round(unit * 1.1), lift: 0.4 }
    : { type: 'hair', file: 'hair.png', dir: 'up', rootY: Math.round(eyeBox.y - unit * 4), amount: Math.round(unit * 0.8), lift: 0.6 };
}

self.onmessage = async (e) => {
  const m = e.data;
  if (m.cmd === 'process') {
    try { const r = await run(m.job); post('done', r); }
    catch (err) { post('error', { message: String(err && err.message || err), stack: String(err && err.stack || '') }); }
  }
};
