// Ayarlar → Güncellemeler kartı, üstteki "Güncelleme var" etiketi ve şeridi
(function () {
  'use strict';
  const $ = (id) => document.getElementById(id);
  const post = (u) => fetch(u, { method: 'POST' }).catch(() => {});
  let st = null, bannerHidden = '';
  const ago = (t) => {
    const m = Math.round((Date.now() - t) / 60000);
    return m < 1 ? 'az önce' : m < 60 ? m + ' dakika önce' : Math.round(m / 60) + ' saat önce';
  };
  function render() {
    if (!st) return;
    const s = st.state;
    const el = $('updState');
    const cur = 'Kullandığın sürüm: ' + st.current;
    const lines = {
      unconfigured: ['Güncelleme adresi henüz ayarlanmadı.', cur + '. Adres eklenince yeni sürümler buradan gelecek.'],
      idle: ['Henüz denetlenmedi.', cur],
      checking: ['Denetleniyor…', cur],
      none: ['Güncelsin.', cur + (st.checked ? ', son denetim ' + ago(st.checked) : '')],
      available: ['Yeni sürüm var: ' + st.version, cur],
      downloading: ['İndiriliyor… %' + Math.round((st.progress || 0) * 100), 'Bitince program birkaç saniyeliğine kapanıp yeni sürümle açılır.'],
      ready: ['Yeni sürüm hazır, yeniden başlatılıyor…', 'Bu sayfa kendiliğinden yenilenecek.'],
      error: ['Güncellenemedi', st.message || ''],
    }[s] || ['', ''];
    el.innerHTML = '';
    el.append(lines[0], Object.assign(document.createElement('small'), { textContent: lines[1] }));
    $('updBar').hidden = s !== 'downloading' && s !== 'ready';
    $('updBarFill').style.width = Math.round((s === 'ready' ? 1 : st.progress || 0) * 100) + '%';
    $('updNotes').hidden = !(s === 'available' && st.notes);
    $('updNotes').textContent = st.notes ? 'Neler değişti: ' + st.notes : '';
    $('updInstall').hidden = !(s === 'available' || (s === 'error' && st.version));
    $('updInstall').textContent = s === 'error' ? 'Tekrar dene' : 'Güncelle ve yeniden başlat';
    $('updCheck').disabled = s === 'checking' || s === 'downloading' || s === 'ready' || s === 'unconfigured';
    $('pillUpdate').hidden = s !== 'available';
    $('pillUpdate').textContent = 'Güncelleme var: ' + (st.version || '');
    // şerit: yeni sürüm ilk görüldüğünde
    const b = $('updBanner');
    if (s === 'available' && bannerHidden !== st.version) {
      $('ubTitle').textContent = 'mimic ' + st.version + ' hazır';
      $('ubText').textContent = st.notes || 'Yeni sürümü yüklemek birkaç saniye sürer.';
      b.hidden = false;
    } else if (s !== 'downloading' && s !== 'ready') b.hidden = true;
  }
  const install = () => {
    if (!confirm('mimic güncellenip yeniden başlatılsın mı?\n\nProgram birkaç saniyeliğine kapanır; yayındaysan karakter o sırada donabilir.')) return;
    post('/api/update/install');
  };
  $('updCheck').onclick = () => post('/api/update/check');
  $('updInstall').onclick = install;
  $('ubInstall').onclick = install;
  $('ubHide').onclick = () => { bannerHidden = st && st.version; $('updBanner').hidden = true; };
  $('pillUpdate').onclick = () => { window.__showTab && window.__showTab('ayarlar'); setTimeout(() => $('updCard').scrollIntoView({ behavior: 'smooth', block: 'center' }), 50); };
  window.addEventListener('chibi-update', (ev) => { st = ev.detail; render(); });
  setInterval(render, 60000);
})();
