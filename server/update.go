// Uygulama içi güncelleme: güncelleme adresindeki latest.json'a bakar,
// yeni sürüm varsa indirir, doğrular ve (Windows'ta) exe'yi değiştirip
// yeniden başlatır.
//
// latest.json örneği:
//
//	{"version":"2.5.0","url":"https://.../mimic.exe","sha256":"<hex>","notes":"Neler değişti"}
package main

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"log"
	"net/http"
	"os"
	"path/filepath"
	"strconv"
	"strings"
	"sync"
	"time"
)

// Güncellemelerin yayınlanacağı adres. Boşsa panel "adres ayarlanmadı" der.
// Derlerken ayarlanır: build.sh, GITHUB_REPO=kullanici/depo verilirse
// https://github.com/kullanici/depo/releases/latest/download/latest.json olur.
var updateURL = ""

type updateManifest struct {
	Version string `json:"version"`
	URL     string `json:"url"`
	SHA256  string `json:"sha256"`
	Notes   string `json:"notes"`
}

type updater struct {
	mu       sync.Mutex
	state    string // unconfigured, idle, checking, none, available, downloading, ready, error
	msg      string
	latest   *updateManifest
	progress float64
	checked  time.Time
	busy     bool
}

var U = &updater{state: "idle"}

func (u *updater) json() []byte {
	u.mu.Lock()
	defer u.mu.Unlock()
	m := map[string]any{"type": "update", "state": u.state, "message": u.msg, "current": version, "progress": u.progress}
	if u.latest != nil {
		m["version"], m["notes"] = u.latest.Version, u.latest.Notes
	}
	if !u.checked.IsZero() {
		m["checked"] = u.checked.UnixMilli()
	}
	return mustJSON(m)
}
func (u *updater) set(state, msg string) {
	u.mu.Lock()
	u.state, u.msg = state, msg
	u.mu.Unlock()
	H.send("settings", u.json())
}

// "2.10.1" > "2.9.3"
func newerVersion(a, b string) bool {
	pa, pb := strings.Split(strings.TrimPrefix(a, "v"), "."), strings.Split(strings.TrimPrefix(b, "v"), ".")
	for i := 0; i < 3; i++ {
		var x, y int
		if i < len(pa) {
			x, _ = strconv.Atoi(pa[i])
		}
		if i < len(pb) {
			y, _ = strconv.Atoi(pb[i])
		}
		if x != y {
			return x > y
		}
	}
	return false
}

func autoUpdateEnabled() bool {
	H.mu.Lock()
	defer H.mu.Unlock()
	var s struct {
		Updates struct {
			Auto *bool `json:"auto"`
		} `json:"updates"`
	}
	json.Unmarshal(H.settings, &s)
	return s.Updates.Auto == nil || *s.Updates.Auto
}

func (u *updater) check(ctx context.Context) {
	if updateURL == "" {
		u.set("unconfigured", "Güncelleme adresi henüz ayarlanmadı.")
		return
	}
	u.mu.Lock()
	if u.busy {
		u.mu.Unlock()
		return
	}
	u.busy = true
	u.mu.Unlock()
	defer func() { u.mu.Lock(); u.busy = false; u.mu.Unlock() }()
	u.set("checking", "")
	ctx, cancel := context.WithTimeout(ctx, 15*time.Second)
	defer cancel()
	req, _ := http.NewRequestWithContext(ctx, "GET", updateURL, nil)
	req.Header.Set("Cache-Control", "no-cache")
	req.Header.Set("User-Agent", "mimic/"+version)
	resp, err := http.DefaultClient.Do(req)
	if err != nil {
		u.set("error", "Güncelleme sunucusuna ulaşılamadı. İnternet bağlantını kontrol et.")
		return
	}
	defer resp.Body.Close()
	var m updateManifest
	if resp.StatusCode != 200 || json.NewDecoder(io.LimitReader(resp.Body, 64<<10)).Decode(&m) != nil || m.Version == "" || m.URL == "" {
		u.set("error", fmt.Sprintf("Güncelleme bilgisi okunamadı (HTTP %d).", resp.StatusCode))
		return
	}
	u.mu.Lock()
	u.checked = time.Now()
	u.latest = &m
	u.mu.Unlock()
	if newerVersion(m.Version, version) {
		u.set("available", "")
	} else {
		u.mu.Lock()
		u.latest = nil
		u.mu.Unlock()
		u.set("none", "")
	}
}

// loop: açılıştan biraz sonra ve 6 saatte bir kendiliğinden denetler
func (u *updater) loop() {
	time.Sleep(8 * time.Second)
	for {
		if autoUpdateEnabled() || updateURL == "" {
			u.check(context.Background())
		}
		time.Sleep(6 * time.Hour)
	}
}

type progressWriter struct {
	w     io.Writer
	n     int64
	total int64
	last  time.Time
}

func (p *progressWriter) Write(b []byte) (int, error) {
	n, err := p.w.Write(b)
	p.n += int64(n)
	if p.total > 0 && time.Since(p.last) > 250*time.Millisecond {
		p.last = time.Now()
		U.mu.Lock()
		U.progress = float64(p.n) / float64(p.total)
		U.mu.Unlock()
		H.send("settings", U.json())
	}
	return n, err
}

// install: indir, doğrula, değiştir, yeniden başlat
func (u *updater) install() error {
	u.mu.Lock()
	m := u.latest
	busy := u.busy
	if m != nil && !busy {
		u.busy = true
	}
	u.mu.Unlock()
	if m == nil {
		return errors.New("yüklenecek güncelleme yok")
	}
	if busy {
		return errors.New("şu an başka bir işlem sürüyor")
	}
	defer func() { u.mu.Lock(); u.busy = false; u.mu.Unlock() }()
	fail := func(msg string) error { u.set("error", msg); return errors.New(msg) }

	u.mu.Lock()
	u.progress = 0
	u.mu.Unlock()
	u.set("downloading", "")
	exe, err := os.Executable()
	if err != nil {
		return fail("Programın konumu bulunamadı.")
	}
	exe, _ = filepath.EvalSymlinks(exe)
	tmp := filepath.Join(filepath.Dir(exe), "mimic.yeni.exe")
	req, _ := http.NewRequest("GET", m.URL, nil)
	req.Header.Set("User-Agent", "mimic/"+version)
	resp, err := (&http.Client{Timeout: 15 * time.Minute}).Do(req)
	if err != nil {
		return fail("İndirme başlamadı: " + err.Error())
	}
	defer resp.Body.Close()
	if resp.StatusCode != 200 {
		return fail(fmt.Sprintf("İndirme başarısız (HTTP %d).", resp.StatusCode))
	}
	f, err := os.Create(tmp)
	if err != nil {
		return fail("Program klasörüne yazılamadı: " + err.Error())
	}
	h := sha256.New()
	pw := &progressWriter{w: io.MultiWriter(f, h), total: resp.ContentLength}
	_, err = io.Copy(pw, io.LimitReader(resp.Body, 512<<20))
	f.Close()
	if err != nil {
		os.Remove(tmp)
		return fail("İndirme yarıda kesildi: " + err.Error())
	}
	if m.SHA256 != "" && !strings.EqualFold(hex.EncodeToString(h.Sum(nil)), strings.TrimSpace(m.SHA256)) {
		os.Remove(tmp)
		return fail("İndirilen dosya doğrulanamadı (bozuk ya da değiştirilmiş). Güncelleme yapılmadı.")
	}
	if st, err := os.Stat(tmp); err != nil || st.Size() < 1<<20 {
		os.Remove(tmp)
		return fail("İndirilen dosya eksik görünüyor. Güncelleme yapılmadı.")
	}
	u.mu.Lock()
	u.progress = 1
	u.mu.Unlock()
	u.set("ready", "Yeni sürüm hazır, program yeniden başlatılıyor…")
	log.Println("güncelleme indirildi:", m.Version)
	time.Sleep(600 * time.Millisecond)
	if err := swapAndRestart(exe, tmp); err != nil {
		os.Remove(tmp)
		return fail("Yeni sürüm başlatılamadı: " + err.Error())
	}
	return nil
}

func updateRoutes(mux *http.ServeMux) {
	mux.HandleFunc("POST /api/update/check", func(w http.ResponseWriter, r *http.Request) {
		go U.check(context.Background())
		w.WriteHeader(204)
	})
	mux.HandleFunc("POST /api/update/install", func(w http.ResponseWriter, r *http.Request) {
		go U.install()
		w.WriteHeader(204)
	})
}
