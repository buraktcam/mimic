// Yerel sunucu koruması: yalnızca bu bilgisayardan ve mimic'in kendi
// sayfalarından gelen istekler kabul edilir. Başka bir web sitesinin
// arka planda localhost'a istek atıp karakteri tetiklemesi, dosya
// yüklemesi ya da ayar değiştirmesi engellenir (DNS rebinding dahil).
package main

import (
	"net"
	"net/http"
	"net/url"
	"strconv"
	"strings"
)

func isLocalHostName(h string) bool {
	h = strings.Trim(strings.ToLower(h), "[]")
	return h == "localhost" || h == "127.0.0.1" || h == "::1"
}

// isLocalOrigin: Origin başlığı mimic'in kendi adresi mi?
func isLocalOrigin(o string) bool {
	u, err := url.Parse(o)
	if err != nil || u.Scheme != "http" {
		return false
	}
	p := u.Port()
	if p == "" {
		p = "80"
	}
	return isLocalHostName(u.Hostname()) && p == strconv.Itoa(port)
}

func guard(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		host := r.Host
		if h, _, err := net.SplitHostPort(host); err == nil {
			host = h
		}
		if !isLocalHostName(host) {
			http.Error(w, "yalnızca bu bilgisayardan erişilebilir", http.StatusForbidden)
			return
		}
		unsafe := r.Method != http.MethodGet && r.Method != http.MethodHead && r.Method != http.MethodOptions
		api := strings.HasPrefix(r.URL.Path, "/api/")
		if unsafe || api {
			origin := r.Header.Get("Origin")
			if origin != "" && !isLocalOrigin(origin) {
				http.Error(w, "başka bir siteden gelen istek reddedildi", http.StatusForbidden)
				return
			}
			// tarayıcılar bu başlığı kendiliğinden ekler: başka siteden gelen istek
			if r.Header.Get("Sec-Fetch-Site") == "cross-site" {
				http.Error(w, "başka bir siteden gelen istek reddedildi", http.StatusForbidden)
				return
			}
		}
		next.ServeHTTP(w, r)
	})
}
