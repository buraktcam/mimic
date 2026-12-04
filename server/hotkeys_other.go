//go:build !windows

package main

// Windows dışında genel kısayol desteği yok (geliştirme/test ortamı)
func applyHotkeys(settings []byte) {
	n := 0
	for _, h := range parseHotkeys(settings) {
		if _, _, ok := parseKeys(h.Keys); ok {
			n++
		}
	}
	hotkeyStatus(nil, n, false)
}
