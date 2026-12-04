// Fırlatma: izleyiciler sohbetten (!fırlat domates) ya da Kick olaylarıyla
// karaktere nesne fırlatır. Nesne listesi ayarlardadır; kendi PNG'leri
// veri klasöründeki throws/ klasörüne yüklenir.
package main

import (
	"encoding/json"
	"fmt"
	"io"
	"math/rand"
	"net/http"
	"os"
	"path/filepath"
	"regexp"
	"strings"
	"time"
)

type ThrowItem struct {
	ID    string `json:"id"`
	Name  string `json:"name"`
	Emoji string `json:"emoji"`
	Image string `json:"image"`
	Expr  string `json:"expr"`
	Off   bool   `json:"off"`
}

type ThrowCfg struct {
	Enabled        bool        `json:"enabled"`
	Cmd            string      `json:"cmd"`
	CooldownGlobal float64     `json:"cooldownGlobal"`
	CooldownUser   float64     `json:"cooldownUser"`
	Items          []ThrowItem `json:"items"`
}

// engine.js DEFAULTS.throw ile aynı tutulmalı
var defaultThrowItems = []ThrowItem{
	{ID: "kalp", Name: "Kalp", Emoji: "❤️", Expr: "neseli"},
	{ID: "domates", Name: "Domates", Emoji: "🍅", Expr: "kizgin"},
	{ID: "yildiz", Name: "Yıldız", Emoji: "⭐", Expr: "saskin"},
	{ID: "cicek", Name: "Çiçek", Emoji: "🌸", Expr: "utangac"},
	{ID: "kek", Name: "Kek", Emoji: "🧁", Expr: "neseli"},
	{ID: "terlik", Name: "Terlik", Emoji: "🩴", Expr: "uzgun"},
}

func parseThrowCfg(settings []byte) ThrowCfg {
	var s struct {
		Throw *ThrowCfg `json:"throw"`
	}
	_ = json.Unmarshal(settings, &s)
	c := ThrowCfg{Enabled: true, Cmd: "!fırlat", CooldownGlobal: 2, CooldownUser: 15}
	if s.Throw != nil {
		c = *s.Throw
		if s.Throw.Items == nil {
			c.Items = nil
		}
	}
	if c.Items == nil {
		c.Items = defaultThrowItems
	}
	if strings.TrimSpace(c.Cmd) == "" {
		c.Cmd = "!fırlat"
	}
	return c
}

var trRepl = strings.NewReplacer("ı", "i", "İ", "i", "ğ", "g", "Ğ", "g", "ü", "u", "Ü", "u", "ş", "s", "Ş", "s", "ö", "o", "Ö", "o", "ç", "c", "Ç", "c", "I", "i")

func trNorm(s string) string { return strings.ToLower(trRepl.Replace(strings.TrimSpace(s))) }

func (c ThrowCfg) active() []ThrowItem {
	out := []ThrowItem{}
	for _, it := range c.Items {
		if !it.Off && it.ID != "" {
			out = append(out, it)
		}
	}
	return out
}

// find: ad, kimlik ya da emoji ile nesne bulur; boş ise rastgele seçer
func (c ThrowCfg) find(arg string) (ThrowItem, bool) {
	list := c.active()
	if len(list) == 0 {
		return ThrowItem{}, false
	}
	a := trNorm(arg)
	if a == "" || a == "*" || a == "rastgele" {
		return list[rand.Intn(len(list))], true
	}
	for _, it := range list {
		if trNorm(it.ID) == a || trNorm(it.Name) == a || (it.Emoji != "" && strings.TrimSpace(arg) == it.Emoji) {
			return it, true
		}
	}
	for _, it := range list { // kısmi eşleşme (domat → domates)
		if len(a) >= 3 && strings.HasPrefix(trNorm(it.Name), a) {
			return it, true
		}
	}
	return ThrowItem{}, false
}

func sendThrow(id string, count int, user string) {
	if count < 1 {
		count = 1
	}
	if count > 40 {
		count = 40
	}
	H.send("", []byte(`{"type":"trigger","trigger":`+string(mustJSON(map[string]any{"kind": "throw", "id": id, "opts": map[string]any{"count": count, "user": user}}))+`}`))
}

// onThrowCmd: sohbet komutu fırlatma ise işler ve true döner
func (k *kickManager) onThrowCmd(user, text string, broadcaster bool) bool {
	k.mu.Lock()
	tc := k.throw
	k.mu.Unlock()
	f := strings.Fields(text)
	if !tc.Enabled || len(f) == 0 || trNorm(f[0]) != trNorm(tc.Cmd) {
		return false
	}
	arg := strings.Join(f[1:], " ")
	e := kickEvent{Kind: "throw", User: user, Text: strings.TrimSpace(f[0] + " " + arg)}
	it, ok := tc.find(arg)
	if !ok {
		e.Result = "yok sayıldı: böyle bir nesne yok"
		k.addEvent(e)
		return true
	}
	now := time.Now()
	k.mu.Lock()
	gk, uk := "throw", "throw|"+strings.ToLower(user)
	wait := ""
	if !broadcaster {
		if t, ok := k.lastCmd[gk]; ok && now.Sub(t) < time.Duration(tc.CooldownGlobal*float64(time.Second)) {
			wait = "genel bekleme süresi"
		} else if t, ok := k.lastUser[uk]; ok && now.Sub(t) < time.Duration(tc.CooldownUser*float64(time.Second)) {
			wait = fmt.Sprintf("kişi başı bekleme (%d sn kaldı)", int((time.Duration(tc.CooldownUser*float64(time.Second))-now.Sub(t))/time.Second)+1)
		}
	}
	if wait == "" {
		k.lastCmd[gk], k.lastUser[uk] = now, now
	}
	k.mu.Unlock()
	if wait != "" {
		e.Result = "yok sayıldı: " + wait
	} else {
		sendThrow(it.ID, 1, user)
		e.Result = "tepki: fırlatıldı " + it.Name
	}
	k.addEvent(e)
	return true
}

var throwFileRe = regexp.MustCompile(`^[a-z0-9_-]{1,40}\.(png|webp|gif|jpg|jpeg)$`)

func throwDir() string { return filepath.Join(dataDir, "throws") }

func throwRoutes(mux *http.ServeMux) {
	mux.HandleFunc("GET /throws/{file}", func(w http.ResponseWriter, r *http.Request) {
		f := r.PathValue("file")
		if !throwFileRe.MatchString(f) {
			http.NotFound(w, r)
			return
		}
		w.Header().Set("Cache-Control", "no-cache")
		http.ServeFile(w, r, filepath.Join(throwDir(), f))
	})
	// Kendi nesne görselini yükle (gövde: dosya). ?name=Domates
	mux.HandleFunc("POST /api/throws", func(w http.ResponseWriter, r *http.Request) {
		ext := strings.ToLower(filepath.Ext(r.URL.Query().Get("file")))
		if ext == "" {
			ext = ".png"
		}
		ext = strings.TrimPrefix(ext, ".")
		if !throwFileRe.MatchString("x." + ext) {
			http.Error(w, "yalnızca PNG, WEBP, GIF ya da JPG", 400)
			return
		}
		b, err := io.ReadAll(io.LimitReader(r.Body, 4<<20+1))
		if err != nil || len(b) == 0 {
			http.Error(w, "dosya okunamadı", 400)
			return
		}
		if len(b) > 4<<20 {
			http.Error(w, "dosya 4 MB'tan büyük", 400)
			return
		}
		os.MkdirAll(throwDir(), 0o755)
		base := slugify(r.URL.Query().Get("name"))
		name := fmt.Sprintf("%s_%d.%s", base, time.Now().UnixMilli()%1000000, ext)
		if len(name) > 44 {
			name = name[len(name)-44:]
		}
		if !throwFileRe.MatchString(name) {
			name = fmt.Sprintf("nesne_%d.%s", time.Now().UnixMilli()%1000000, ext)
		}
		if err := os.WriteFile(filepath.Join(throwDir(), name), b, 0o644); err != nil {
			http.Error(w, err.Error(), 500)
			return
		}
		w.Header().Set("Content-Type", "application/json")
		w.Write(mustJSON(map[string]string{"file": name}))
	})
	mux.HandleFunc("DELETE /api/throws/{file}", func(w http.ResponseWriter, r *http.Request) {
		f := r.PathValue("file")
		if !throwFileRe.MatchString(f) {
			http.Error(w, "geçersiz", 400)
			return
		}
		os.Remove(filepath.Join(throwDir(), f))
		w.WriteHeader(204)
	})
}
