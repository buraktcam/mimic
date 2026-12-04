// Karakter yönetimi: içe aktarma (sihirbazdan dosya yükleme), silme (çöpe taşıma),
// .mimic dışa/içe aktarma ve Stream Deck / kısayol tetikleyicisi.
package main

import (
	"archive/zip"
	"bytes"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"os"
	"path/filepath"
	"regexp"
	"strings"
	"time"
)

var idRe = regexp.MustCompile(`^[a-z0-9][a-z0-9_-]{0,39}$`)
var fileRe = regexp.MustCompile(`^[A-Za-z0-9][A-Za-z0-9_.-]{0,80}$`)

func charPath(id string) (string, bool) {
	if !idRe.MatchString(id) {
		return "", false
	}
	return filepath.Join(charDir, id), true
}

// Türkçe/boşluklu addan güvenli kimlik
func slugify(s string) string {
	r := strings.NewReplacer("ı", "i", "İ", "i", "ğ", "g", "Ğ", "g", "ü", "u", "Ü", "u", "ş", "s", "Ş", "s", "ö", "o", "Ö", "o", "ç", "c", "Ç", "c")
	s = strings.ToLower(r.Replace(s))
	b := strings.Builder{}
	for _, c := range s {
		switch {
		case c >= 'a' && c <= 'z', c >= '0' && c <= '9':
			b.WriteRune(c)
		case c == ' ' || c == '-' || c == '_':
			b.WriteRune('_')
		}
	}
	out := strings.Trim(b.String(), "_")
	if out == "" {
		out = "karakter"
	}
	if len(out) > 32 {
		out = out[:32]
	}
	return out
}

func uniqueID(base string) string {
	id := slugify(base)
	if _, err := os.Stat(filepath.Join(charDir, id)); os.IsNotExist(err) {
		return id
	}
	for i := 2; i < 1000; i++ {
		c := fmt.Sprintf("%s_%d", id, i)
		if _, err := os.Stat(filepath.Join(charDir, c)); os.IsNotExist(err) {
			return c
		}
	}
	return fmt.Sprintf("%s_%d", id, time.Now().Unix())
}

func charRoutes(mux *http.ServeMux) {
	// Yeni karakter kimliği ayır (sihirbaz)
	mux.HandleFunc("POST /api/chars/new", func(w http.ResponseWriter, r *http.Request) {
		var q struct {
			Name string `json:"name"`
		}
		json.NewDecoder(io.LimitReader(r.Body, 4096)).Decode(&q)
		id := uniqueID(q.Name)
		// geçici klasör: tamamlanınca adı verilir
		if err := os.MkdirAll(filepath.Join(charDir, ".yukleniyor_"+id), 0o755); err != nil {
			http.Error(w, err.Error(), 500)
			return
		}
		w.Header().Set("Content-Type", "application/json")
		w.Write(mustJSON(map[string]string{"id": id}))
	})
	mux.HandleFunc("PUT /api/chars/{id}/file/{name}", func(w http.ResponseWriter, r *http.Request) {
		id, name := r.PathValue("id"), r.PathValue("name")
		if !idRe.MatchString(id) || !fileRe.MatchString(name) {
			http.Error(w, "geçersiz ad", 400)
			return
		}
		dir := filepath.Join(charDir, ".yukleniyor_"+id)
		if _, err := os.Stat(dir); err != nil {
			http.Error(w, "yükleme oturumu yok", 404)
			return
		}
		f, err := os.Create(filepath.Join(dir, name))
		if err != nil {
			http.Error(w, err.Error(), 500)
			return
		}
		_, err = io.Copy(f, io.LimitReader(r.Body, 64<<20))
		f.Close()
		if err != nil {
			http.Error(w, err.Error(), 500)
			return
		}
		w.WriteHeader(204)
	})
	mux.HandleFunc("POST /api/chars/{id}/finish", func(w http.ResponseWriter, r *http.Request) {
		id := r.PathValue("id")
		if !idRe.MatchString(id) {
			http.Error(w, "geçersiz", 400)
			return
		}
		tmp, dst := filepath.Join(charDir, ".yukleniyor_"+id), filepath.Join(charDir, id)
		if _, err := os.Stat(filepath.Join(tmp, "character.json")); err != nil {
			http.Error(w, "character.json eksik", 400)
			return
		}
		if err := os.Rename(tmp, dst); err != nil {
			http.Error(w, err.Error(), 500)
			return
		}
		H.send("", []byte(`{"type":"chars"}`))
		w.WriteHeader(204)
	})
	// Düzenleme: değişen parçalar önce .duzenle_<id> klasörüne yüklenir, sonra tek seferde uygulanır
	mux.HandleFunc("PUT /api/chars/{id}/edit/{name}", func(w http.ResponseWriter, r *http.Request) {
		id, name := r.PathValue("id"), r.PathValue("name")
		if _, ok := charPath(id); !ok || !fileRe.MatchString(name) || name == "character.json" {
			http.Error(w, "geçersiz ad", 400)
			return
		}
		dir := filepath.Join(charDir, ".duzenle_"+id)
		os.MkdirAll(dir, 0o755)
		f, err := os.Create(filepath.Join(dir, name))
		if err != nil {
			http.Error(w, err.Error(), 500)
			return
		}
		_, err = io.Copy(f, io.LimitReader(r.Body, 64<<20))
		f.Close()
		if err != nil {
			http.Error(w, err.Error(), 500)
			return
		}
		w.WriteHeader(204)
	})
	mux.HandleFunc("POST /api/chars/{id}/edit-cancel", func(w http.ResponseWriter, r *http.Request) {
		id := r.PathValue("id")
		if _, ok := charPath(id); ok {
			os.RemoveAll(filepath.Join(charDir, ".duzenle_"+id))
		}
		w.WriteHeader(204)
	})
	mux.HandleFunc("POST /api/chars/{id}/edit-apply", func(w http.ResponseWriter, r *http.Request) {
		id := r.PathValue("id")
		p, ok := charPath(id)
		if !ok {
			http.Error(w, "geçersiz", 400)
			return
		}
		var q struct {
			Config json.RawMessage `json:"config"`
			Remove []string        `json:"remove"`
		}
		if err := json.NewDecoder(io.LimitReader(r.Body, 4<<20)).Decode(&q); err != nil || !json.Valid(q.Config) || len(q.Config) < 2 {
			http.Error(w, "geçersiz istek", 400)
			return
		}
		if _, err := os.Stat(filepath.Join(p, "character.json")); err != nil {
			http.Error(w, "karakter bulunamadı", 404)
			return
		}
		// önceki hâlin yedeği: .cop/<id>_onceki (her kayıtta yenilenir)
		bak := filepath.Join(charDir, ".cop", id+"_onceki")
		os.RemoveAll(bak)
		if err := copyDir(p, bak); err != nil {
			http.Error(w, "yedek alınamadı: "+err.Error(), 500)
			return
		}
		stage := filepath.Join(charDir, ".duzenle_"+id)
		if entries, err := os.ReadDir(stage); err == nil {
			for _, e := range entries {
				if e.IsDir() || !fileRe.MatchString(e.Name()) {
					continue
				}
				dst := filepath.Join(p, e.Name())
				os.Remove(dst)
				if err := os.Rename(filepath.Join(stage, e.Name()), dst); err != nil {
					http.Error(w, err.Error(), 500)
					return
				}
			}
		}
		os.RemoveAll(stage)
		for _, n := range q.Remove {
			if fileRe.MatchString(n) && n != "character.json" {
				os.Remove(filepath.Join(p, n))
			}
		}
		var pretty bytes.Buffer
		if json.Indent(&pretty, q.Config, "", "  ") != nil {
			pretty.Write(q.Config)
		}
		if err := os.WriteFile(filepath.Join(p, "character.json"), pretty.Bytes(), 0o644); err != nil {
			http.Error(w, err.Error(), 500)
			return
		}
		H.send("", []byte(`{"type":"chars"}`))
		H.send("", []byte(`{"type":"reload"}`))
		w.WriteHeader(204)
	})
	// Silme: kalıcı silmez, characters/.cop klasörüne taşır (geri alınabilir)
	mux.HandleFunc("DELETE /api/chars/{id}", func(w http.ResponseWriter, r *http.Request) {
		p, ok := charPath(r.PathValue("id"))
		if !ok {
			http.Error(w, "geçersiz", 400)
			return
		}
		trash := filepath.Join(charDir, ".cop")
		os.MkdirAll(trash, 0o755)
		dst := filepath.Join(trash, r.PathValue("id")+"_"+time.Now().Format("20060102_150405"))
		if err := os.Rename(p, dst); err != nil {
			http.Error(w, err.Error(), 500)
			return
		}
		H.send("", []byte(`{"type":"chars"}`))
		w.WriteHeader(204)
	})
	// .mimic dışa aktarma: karakter dosyaları + tepki eşleşmeleri
	mux.HandleFunc("GET /api/chars/{id}/export", func(w http.ResponseWriter, r *http.Request) {
		id := r.PathValue("id")
		p, ok := charPath(id)
		if !ok {
			http.Error(w, "geçersiz", 400)
			return
		}
		entries, err := os.ReadDir(p)
		if err != nil {
			http.NotFound(w, r)
			return
		}
		w.Header().Set("Content-Type", "application/octet-stream")
		w.Header().Set("Content-Disposition", fmt.Sprintf(`attachment; filename="%s.mimic"`, id))
		zw := zip.NewWriter(w)
		for _, e := range entries {
			if e.IsDir() {
				continue
			}
			b, err := os.ReadFile(filepath.Join(p, e.Name()))
			if err != nil {
				continue
			}
			fw, _ := zw.CreateHeader(&zip.FileHeader{Name: "karakter/" + e.Name(), Method: zip.Store})
			fw.Write(b)
		}
		// tepkiler (Kick olay ve komut eşleşmeleri, kısayollar) — karakterle birlikte taşınır
		H.mu.Lock()
		var s map[string]any
		json.Unmarshal(H.settings, &s)
		H.mu.Unlock()
		react := map[string]any{"format": "mimic-1", "id": id}
		if k, ok := s["kick"].(map[string]any); ok {
			react["events"], react["commands"] = k["events"], k["commands"]
		}
		react["hotkeys"], react["auto"], react["idle"] = s["hotkeys"], s["auto"], s["idle"]
		fw, _ := zw.Create("mimic.json")
		fw.Write(mustJSON(react))
		zw.Close()
	})
	// .mimic içe aktarma (gövde: dosyanın kendisi). ?reactions=1 ise tepkiler de alınır.
	mux.HandleFunc("POST /api/chars/import", func(w http.ResponseWriter, r *http.Request) {
		body, err := io.ReadAll(io.LimitReader(r.Body, 512<<20))
		if err != nil {
			http.Error(w, err.Error(), 400)
			return
		}
		zr, err := zip.NewReader(bytes.NewReader(body), int64(len(body)))
		if err != nil {
			http.Error(w, "geçerli bir .mimic dosyası değil", 400)
			return
		}
		var meta map[string]any
		var cj []byte
		for _, f := range zr.File {
			if f.Name == "mimic.json" {
				rc, _ := f.Open()
				b, _ := io.ReadAll(io.LimitReader(rc, 1<<20))
				rc.Close()
				json.Unmarshal(b, &meta)
			}
			if f.Name == "karakter/character.json" {
				rc, _ := f.Open()
				cj, _ = io.ReadAll(io.LimitReader(rc, 1<<20))
				rc.Close()
			}
		}
		if cj == nil {
			http.Error(w, "dosyada karakter yok", 400)
			return
		}
		var c struct {
			Name string `json:"name"`
		}
		json.Unmarshal(cj, &c)
		base := c.Name
		if id, ok := meta["id"].(string); ok && base == "" {
			base = id
		}
		id := uniqueID(base)
		dst := filepath.Join(charDir, id)
		os.MkdirAll(dst, 0o755)
		for _, f := range zr.File {
			if !strings.HasPrefix(f.Name, "karakter/") || f.FileInfo().IsDir() {
				continue
			}
			name := strings.TrimPrefix(f.Name, "karakter/")
			if !fileRe.MatchString(name) {
				continue
			}
			rc, err := f.Open()
			if err != nil {
				continue
			}
			out, err := os.Create(filepath.Join(dst, name))
			if err == nil {
				io.Copy(out, io.LimitReader(rc, 64<<20))
				out.Close()
			}
			rc.Close()
		}
		applied := false
		if r.URL.Query().Get("reactions") == "1" && meta != nil {
			applySettingsPatch(func(s map[string]any) {
				k, _ := s["kick"].(map[string]any)
				if k == nil {
					k = map[string]any{}
				}
				if v, ok := meta["events"]; ok && v != nil {
					k["events"] = v
				}
				if v, ok := meta["commands"]; ok && v != nil {
					k["commands"] = v
				}
				s["kick"] = k
				for _, key := range []string{"hotkeys", "auto", "idle"} {
					if v, ok := meta[key]; ok && v != nil {
						s[key] = v
					}
				}
			})
			applied = true
		}
		H.send("", []byte(`{"type":"chars"}`))
		w.Header().Set("Content-Type", "application/json")
		w.Write(mustJSON(map[string]any{"id": id, "reactions": applied}))
	})
	// Stream Deck "Web sitesi" düğmesi ve tarayıcıdan tetikleme: GET ile çalışır
	mux.HandleFunc("GET /api/do", func(w http.ResponseWriter, r *http.Request) {
		q := r.URL.Query()
		msg := doTrigger(q.Get("kind"), q.Get("id"))
		w.Header().Set("Content-Type", "text/plain; charset=utf-8")
		w.Write([]byte(msg))
	})
}

// doTrigger: kısayol, Stream Deck ve testlerin ortak yolu
func doTrigger(kind, id string) string {
	switch kind {
	case "expression", "action", "motion":
		H.send("", []byte(`{"type":"trigger","trigger":`+string(mustJSON(map[string]any{"kind": kind, "id": id, "opts": map[string]any{}}))+`}`))
		return "tamam: " + kind + " " + id
	case "throw", "rain":
		n := 1
		if kind == "rain" {
			n = 12
		}
		if id == "" {
			id = "*"
		}
		sendThrow(id, n, "")
		return "fırlatma: " + id
	case "character":
		if _, ok := charPath(id); !ok {
			return "geçersiz karakter"
		}
		applySettingsPatch(func(s map[string]any) { s["character"] = id })
		return "karakter: " + id
	}
	return "bilinmeyen tür"
}

// Ayarları sunucu tarafında değiştir, kaydet ve herkese yayınla
func applySettingsPatch(fn func(map[string]any)) {
	H.mu.Lock()
	var s map[string]any
	if json.Unmarshal(H.settings, &s) != nil || s == nil {
		s = map[string]any{}
	}
	fn(s)
	b := compact(mustJSON(s))
	H.settings = b
	H.mu.Unlock()
	saveSettings(b)
	K.apply(b)
	applyHotkeys(b)
	H.send("", []byte(`{"type":"settings","settings":`+string(b)+`}`))
}

func copyDir(src, dst string) error {
	if err := os.MkdirAll(dst, 0o755); err != nil {
		return err
	}
	entries, err := os.ReadDir(src)
	if err != nil {
		return err
	}
	for _, e := range entries {
		if e.IsDir() {
			continue
		}
		b, err := os.ReadFile(filepath.Join(src, e.Name()))
		if err != nil {
			return err
		}
		if err := os.WriteFile(filepath.Join(dst, e.Name()), b, 0o644); err != nil {
			return err
		}
	}
	return nil
}
