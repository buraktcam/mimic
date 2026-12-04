// mimic by buto – mikrofona tepki veren PNGTuber programı.
// OBS Browser Source için overlay sayfasını, ayar sayfasını ve karakter
// dosyalarını sunar; ayar değişikliklerini SSE ile anında iletir.
package main

import (
	"bytes"
	"embed"
	"encoding/json"
	"errors"
	"flag"
	"fmt"
	"io"
	"log"
	"net"
	"net/http"
	"os"
	"path/filepath"
	"sort"
	"strings"
	"sync"
	"time"
)

const appName = "mimic by buto"
const version = "2.5.0"

//go:embed web
var webFS embed.FS

// İlk çalıştırmada characters klasörüne konan rehber
//
//go:embed assets/KARAKTER_EKLEME.txt
var charGuide []byte

var (
	dataDir   string
	charDir   string
	settingsF string
	port      int
	baseURL   string
	firstRun  bool
)

// ---------------------------------------------------------------- SSE hub

type client struct {
	role string
	ch   chan []byte
}

type hub struct {
	mu       sync.Mutex
	clients  map[*client]struct{}
	settings json.RawMessage
	devices  json.RawMessage // son bildirilen mikrofon listesi (overlay)
	status   json.RawMessage // son overlay durumu
}

var H = &hub{clients: map[*client]struct{}{}}

func (h *hub) add(role string) *client {
	c := &client{role: role, ch: make(chan []byte, 64)}
	h.mu.Lock()
	h.clients[c] = struct{}{}
	h.mu.Unlock()
	h.presence()
	return c
}

func (h *hub) remove(c *client) {
	h.mu.Lock()
	delete(h.clients, c)
	h.mu.Unlock()
	h.presence()
}

// send: hedef role göre yayın (boş = herkes). Yavaş istemci akışı tıkamaz.
func (h *hub) send(role string, msg []byte) {
	h.mu.Lock()
	for c := range h.clients {
		if role == "" || c.role == role {
			select {
			case c.ch <- msg:
			default:
			}
		}
	}
	h.mu.Unlock()
}

func (h *hub) counts() (ov, st int) {
	h.mu.Lock()
	defer h.mu.Unlock()
	for c := range h.clients {
		switch c.role {
		case "overlay":
			ov++
		case "settings":
			st++
		}
	}
	return
}

func (h *hub) presence() {
	ov, st := h.counts()
	b, _ := json.Marshal(map[string]any{"type": "presence", "overlays": ov, "settings": st})
	h.send("", b)
}

func mustJSON(v any) []byte { b, _ := json.Marshal(v); return b }

// SSE satırları tek satır olmalı: JSON'u sıkıştır (dosyadaki satır sonları akışı bozmasın)
func compact(b []byte) []byte {
	var buf bytes.Buffer
	if err := json.Compact(&buf, b); err != nil {
		return b
	}
	return buf.Bytes()
}

// ---------------------------------------------------------------- ayarlar

func loadSettings() {
	b, err := os.ReadFile(settingsF)
	if err != nil || !json.Valid(b) {
		firstRun = err != nil
		b = []byte("{}")
	}
	H.settings = compact(b)
}

func saveSettings(b []byte) error {
	tmp := settingsF + ".tmp"
	if err := os.WriteFile(tmp, b, 0o644); err != nil {
		return err
	}
	return os.Rename(tmp, settingsF)
}

// ---------------------------------------------------------------- karakterler

type charInfo struct {
	ID        string `json:"id"`
	Name      string `json:"name"`
	Format    string `json:"format"`
	Thumbnail string `json:"thumbnail,omitempty"`
	Error     string `json:"error,omitempty"`
}

func listCharacters() []charInfo {
	out := []charInfo{}
	entries, err := os.ReadDir(charDir)
	if err != nil {
		return out
	}
	for _, e := range entries {
		if !e.IsDir() || strings.HasPrefix(e.Name(), ".") {
			continue
		}
		ci := charInfo{ID: e.Name(), Name: e.Name()}
		b, err := os.ReadFile(filepath.Join(charDir, e.Name(), "character.json"))
		if err != nil {
			ci.Error = "character.json bulunamadı"
		} else {
			var m struct {
				Name      string `json:"name"`
				Format    string `json:"format"`
				Thumbnail string `json:"thumbnail"`
			}
			if err := json.Unmarshal(b, &m); err != nil {
				ci.Error = "character.json okunamadı: " + err.Error()
			} else {
				if m.Name != "" {
					ci.Name = m.Name
				}
				ci.Format = m.Format
				ci.Thumbnail = m.Thumbnail
			}
		}
		out = append(out, ci)
	}
	sort.Slice(out, func(i, j int) bool { return strings.ToLower(out[i].Name) < strings.ToLower(out[j].Name) })
	return out
}

// İlk çalıştırmada boş characters klasörünü ve rehberini oluştur.
// Program hazır karakterle gelmez; karakter panelden oluşturulur ya da
// .mimic dosyasıyla eklenir.
func ensureCharacters() {
	if _, err := os.Stat(charDir); err == nil {
		return
	}
	if err := os.MkdirAll(charDir, 0o755); err == nil {
		_ = os.WriteFile(filepath.Join(charDir, "KARAKTER_EKLEME.txt"), charGuide, 0o644)
	}
}

// ---------------------------------------------------------------- HTTP

func serveEmbedded(w http.ResponseWriter, r *http.Request, name string) {
	b, err := webFS.ReadFile("web/" + name)
	if err != nil {
		http.NotFound(w, r)
		return
	}
	switch {
	case strings.HasSuffix(name, ".html"):
		w.Header().Set("Content-Type", "text/html; charset=utf-8")
	case strings.HasSuffix(name, ".js"):
		w.Header().Set("Content-Type", "text/javascript; charset=utf-8")
	case strings.HasSuffix(name, ".css"):
		w.Header().Set("Content-Type", "text/css; charset=utf-8")
	case strings.HasSuffix(name, ".png"):
		w.Header().Set("Content-Type", "image/png")
	case strings.HasSuffix(name, ".webp"):
		w.Header().Set("Content-Type", "image/webp")
	case strings.HasSuffix(name, ".woff2"):
		w.Header().Set("Content-Type", "font/woff2")
		w.Header().Set("Cache-Control", "max-age=604800")
		w.Write(b)
		return
	}
	w.Header().Set("Cache-Control", "no-cache")
	w.Write(b)
}

func routes() *http.ServeMux {
	mux := http.NewServeMux()

	mux.HandleFunc("GET /{$}", func(w http.ResponseWriter, r *http.Request) {
		http.Redirect(w, r, "/ayarlar", http.StatusFound)
	})
	mux.HandleFunc("GET /favicon.ico", func(w http.ResponseWriter, r *http.Request) { serveEmbedded(w, r, "mimic-icon.png") })
	mux.HandleFunc("GET /ayarlar", func(w http.ResponseWriter, r *http.Request) { serveEmbedded(w, r, "settings.html") })
	mux.HandleFunc("GET /overlay", func(w http.ResponseWriter, r *http.Request) { serveEmbedded(w, r, "overlay.html") })
	mux.HandleFunc("GET /static/{file}", func(w http.ResponseWriter, r *http.Request) {
		f := r.PathValue("file")
		if strings.Contains(f, "..") || strings.Contains(f, "/") {
			http.NotFound(w, r)
			return
		}
		serveEmbedded(w, r, f)
	})

	// Karakter dosyaları (yalnızca characters klasörü içinden)
	mux.HandleFunc("GET /characters/{rest...}", func(w http.ResponseWriter, r *http.Request) {
		rel := filepath.FromSlash(r.PathValue("rest"))
		full := filepath.Join(charDir, rel)
		if !strings.HasPrefix(full, charDir+string(os.PathSeparator)) {
			http.NotFound(w, r)
			return
		}
		w.Header().Set("Cache-Control", "no-cache")
		http.ServeFile(w, r, full)
	})

	mux.HandleFunc("GET /api/info", func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "application/json")
		w.Write(mustJSON(map[string]any{
			"version": version, "overlayURL": baseURL + "/overlay",
			"dataDir": dataDir, "charDir": charDir,
		}))
	})

	mux.HandleFunc("GET /api/characters", func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "application/json")
		w.Header().Set("Cache-Control", "no-store")
		w.Write(mustJSON(listCharacters()))
	})

	mux.HandleFunc("GET /api/settings", func(w http.ResponseWriter, r *http.Request) {
		H.mu.Lock()
		s := H.settings
		H.mu.Unlock()
		w.Header().Set("Content-Type", "application/json")
		w.Header().Set("Cache-Control", "no-store")
		w.Write(s)
	})

	mux.HandleFunc("PUT /api/settings", func(w http.ResponseWriter, r *http.Request) {
		b, err := io.ReadAll(io.LimitReader(r.Body, 1<<20))
		if err != nil || !json.Valid(b) || !strings.HasPrefix(strings.TrimSpace(string(b)), "{") {
			http.Error(w, "geçersiz JSON", http.StatusBadRequest)
			return
		}
		b = compact(b)
		H.mu.Lock()
		H.settings = b
		H.mu.Unlock()
		if err := saveSettings(b); err != nil {
			log.Println("ayar kaydı:", err)
		}
		K.apply(b)
		applyHotkeys(b)
		H.send("", []byte(`{"type":"settings","settings":`+string(b)+`}`))
		w.WriteHeader(http.StatusNoContent)
	})

	// Overlay → ayar sayfası: seviye, cihaz listesi, durum
	mux.HandleFunc("POST /api/report", func(w http.ResponseWriter, r *http.Request) {
		b, err := io.ReadAll(io.LimitReader(r.Body, 64<<10))
		if err != nil || !json.Valid(b) {
			http.Error(w, "geçersiz", http.StatusBadRequest)
			return
		}
		b = compact(b)
		var k struct {
			Kind string `json:"kind"`
		}
		json.Unmarshal(b, &k)
		H.mu.Lock()
		switch k.Kind {
		case "devices":
			H.devices = b
		case "status":
			H.status = b
		}
		H.mu.Unlock()
		H.send("settings", []byte(`{"type":"report","report":`+string(b)+`}`))
		w.WriteHeader(http.StatusNoContent)
	})

	// Yedek mod: ayar sekmesinin mikrofon seviyesi → overlay
	mux.HandleFunc("POST /api/level", func(w http.ResponseWriter, r *http.Request) {
		b, err := io.ReadAll(io.LimitReader(r.Body, 1024))
		if err != nil || !json.Valid(b) {
			http.Error(w, "geçersiz", http.StatusBadRequest)
			return
		}
		b = compact(b)
		H.send("overlay", []byte(`{"type":"level","level":`+string(b)+`}`))
		w.WriteHeader(http.StatusNoContent)
	})

	// Tepki tetikleme (ayar sayfası; ileride Kick olayları)
	mux.HandleFunc("POST /api/trigger", func(w http.ResponseWriter, r *http.Request) {
		b, err := io.ReadAll(io.LimitReader(r.Body, 4096))
		if err != nil || !json.Valid(b) {
			http.Error(w, "geçersiz", http.StatusBadRequest)
			return
		}
		b = compact(b)
		H.send("", []byte(`{"type":"trigger","trigger":`+string(b)+`}`))
		w.WriteHeader(http.StatusNoContent)
	})

	// Kick: kanal adından sohbet odası numarası
	mux.HandleFunc("POST /api/kick/lookup", func(w http.ResponseWriter, r *http.Request) {
		var q struct {
			Channel string `json:"channel"`
			Raw     string `json:"raw"` // kullanıcının tarayıcıdan yapıştırdığı API yanıtı
		}
		json.NewDecoder(io.LimitReader(r.Body, 4<<20)).Decode(&q)
		w.Header().Set("Content-Type", "application/json")
		var cr, ch int64
		var err error
		if strings.TrimSpace(q.Raw) != "" {
			cr, ch, err = parseChannelJSON([]byte(q.Raw))
		} else {
			cr, ch, err = lookupChannel(q.Channel)
		}
		if err != nil {
			w.Write(mustJSON(map[string]any{"error": err.Error()}))
			return
		}
		w.Write(mustJSON(map[string]any{"chatroomId": cr, "channelId": ch}))
	})
	// Kick: olay/komut denemesi (gerçek olay gibi işlenir)
	mux.HandleFunc("POST /api/kick/test", func(w http.ResponseWriter, r *http.Request) {
		var q struct {
			Kind string `json:"kind"`
			Chat string `json:"chat"`
			User string `json:"user"`
		}
		json.NewDecoder(io.LimitReader(r.Body, 4096)).Decode(&q)
		if q.User == "" {
			q.User = "deneme"
		}
		if q.Chat != "" {
			K.onChat(q.User, q.Chat, false)
		} else {
			K.fire(q.Kind, kickEvent{Kind: q.Kind, User: q.User, Text: "(deneme)", Count: 1})
		}
		w.WriteHeader(http.StatusNoContent)
	})

	mux.HandleFunc("POST /api/reload", func(w http.ResponseWriter, r *http.Request) {
		H.send("", []byte(`{"type":"reload"}`))
		w.WriteHeader(http.StatusNoContent)
	})

	mux.HandleFunc("POST /api/open-folder", func(w http.ResponseWriter, r *http.Request) {
		openPath(charDir)
		w.WriteHeader(http.StatusNoContent)
	})

	mux.HandleFunc("GET /api/events", func(w http.ResponseWriter, r *http.Request) {
		fl, ok := w.(http.Flusher)
		if !ok {
			http.Error(w, "akış desteklenmiyor", http.StatusInternalServerError)
			return
		}
		role := r.URL.Query().Get("role")
		if role != "overlay" && role != "settings" && role != "preview" {
			role = "preview"
		}
		w.Header().Set("Content-Type", "text/event-stream")
		w.Header().Set("Cache-Control", "no-store")
		w.Header().Set("Connection", "keep-alive")

		c := H.add(role)
		defer H.remove(c)

		// Başlangıç durumu
		H.mu.Lock()
		init := [][]byte{[]byte(`{"type":"settings","settings":` + string(H.settings) + `}`)}
		if role == "settings" {
			if H.devices != nil {
				init = append(init, []byte(`{"type":"report","report":`+string(H.devices)+`}`))
			}
			if H.status != nil {
				init = append(init, []byte(`{"type":"report","report":`+string(H.status)+`}`))
			}
		}
		H.mu.Unlock()
		ov, st := H.counts()
		init = append(init, mustJSON(map[string]any{"type": "presence", "overlays": ov, "settings": st}))
		if role == "settings" {
			init = append(init, K.statusJSON())
			H.mu.Lock()
			if lastHotkeyStatus != nil {
				init = append(init, lastHotkeyStatus)
			}
			H.mu.Unlock()
			init = append(init, U.json())
		}
		fmt.Fprint(w, "retry: 1500\n\n")
		for _, m := range init {
			fmt.Fprintf(w, "data: %s\n\n", m)
		}
		fl.Flush()

		ping := time.NewTicker(15 * time.Second)
		defer ping.Stop()
		for {
			select {
			case <-r.Context().Done():
				return
			case m := <-c.ch:
				fmt.Fprintf(w, "data: %s\n\n", m)
				// Kuyrukta bekleyenleri tek seferde gönder
				for n := len(c.ch); n > 0; n-- {
					fmt.Fprintf(w, "data: %s\n\n", <-c.ch)
				}
				fl.Flush()
			case <-ping.C:
				fmt.Fprint(w, ": ping\n\n")
				fl.Flush()
			}
		}
	})
	charRoutes(mux)
	throwRoutes(mux)
	updateRoutes(mux)
	return mux
}

func main() {
	flag.IntVar(&port, "port", 7799, "dinlenecek port")
	dirFlag := flag.String("dir", "", "veri klasörü (varsayılan: exe'nin bulunduğu klasör)")
	noTray := flag.Bool("notray", false, "sistem tepsisi simgesi olmadan çalış")
	flag.StringVar(&pusherURL, "pusher", pusherURL, "Kick Pusher adresi (test için)")
	flag.StringVar(&updateURL, "update-url", updateURL, "güncelleme bilgisi adresi (latest.json)")
	afterUpdate := flag.Bool("after-update", false, "güncellemeden sonra başlatıldı")
	flag.Parse()

	if *dirFlag != "" {
		dataDir, _ = filepath.Abs(*dirFlag)
	} else {
		exe, err := os.Executable()
		if err != nil {
			fatal("Program konumu bulunamadı: " + err.Error())
		}
		exe, _ = filepath.EvalSymlinks(exe)
		dataDir = filepath.Dir(exe)
	}
	charDir = filepath.Join(dataDir, "characters")
	settingsF = filepath.Join(dataDir, "settings.json")
	baseURL = fmt.Sprintf("http://localhost:%d", port)

	ln, err := net.Listen("tcp", fmt.Sprintf("127.0.0.1:%d", port))
	// güncellemeden sonra: eski süreç portu bırakana kadar bekle
	for i := 0; err != nil && *afterUpdate && i < 40; i++ {
		time.Sleep(250 * time.Millisecond)
		ln, err = net.Listen("tcp", fmt.Sprintf("127.0.0.1:%d", port))
	}
	if err != nil {
		// Büyük ihtimalle zaten çalışıyor: ayarları aç ve çık.
		if isOurs() {
			openPanel()
			return
		}
		fatal(fmt.Sprintf("%d portu başka bir program tarafından kullanılıyor.\n\n%v", port, err))
	}

	if err := os.MkdirAll(dataDir, 0o755); err != nil {
		fatal("Veri klasörü oluşturulamadı: " + err.Error())
	}
	if lf, err := os.Create(filepath.Join(dataDir, "mimic.log")); err == nil {
		log.SetOutput(lf)
	}
	ensureCharacters()
	loadSettings()
	K.apply(H.settings)
	applyHotkeys(H.settings)

	srv := &http.Server{Handler: guard(routes()), ReadHeaderTimeout: 10 * time.Second}
	theServer = srv
	if *afterUpdate {
		go cleanupOldExe()
		// eski süreç kısayolları bırakana kadar bekleyip yeniden kaydet
		go func() { time.Sleep(3 * time.Second); H.mu.Lock(); b := H.settings; H.mu.Unlock(); applyHotkeys(b) }()
	}
	go U.loop()
	go func() {
		if err := srv.Serve(ln); err != nil && !errors.Is(err, http.ErrServerClosed) {
			fatal("Sunucu hatası: " + err.Error())
		}
	}()
	log.Printf("%s %s çalışıyor: %s (veri: %s)", appName, version, baseURL, dataDir)

	if firstRun {
		go func() { time.Sleep(400 * time.Millisecond); openPanel() }()
	}
	runTray(*noTray)
}

var theServer *http.Server

// shutdownServer: portu hemen bırakır (güncelleme sonrası yeni süreç açılabilsin)
func shutdownServer() {
	if theServer != nil {
		theServer.Close()
	}
}

func isOurs() bool {
	cl := http.Client{Timeout: 800 * time.Millisecond}
	r, err := cl.Get(baseURL + "/api/info")
	if err != nil {
		return false
	}
	defer r.Body.Close()
	var m map[string]any
	return json.NewDecoder(r.Body).Decode(&m) == nil && m["version"] != nil
}
