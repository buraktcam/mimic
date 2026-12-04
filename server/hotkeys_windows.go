//go:build windows

package main

import "sync"

var (
	pRegisterHotKey   = user32.NewProc("RegisterHotKey")
	pUnregisterHotKey = user32.NewProc("UnregisterHotKey")

	hkMu      sync.Mutex
	hkPending []Hotkey
	hkActive  []Hotkey
)

const wmHotkey = 0x0312
const wmApplyHotkeys = 0x8002 // WM_APP+2: kısayolları pencere iş parçacığında yeniden kaydet

// Ayar değişince çağrılır; kayıt işini tepsi penceresinin iş parçacığına bırakır
func applyHotkeys(settings []byte) {
	hkMu.Lock()
	hkPending = parseHotkeys(settings)
	hkMu.Unlock()
	if trayHwnd != 0 {
		pPostMessageW.Call(trayHwnd, wmApplyHotkeys, 0, 0)
	}
}

// Tepsi penceresinin iş parçacığında çalışır
func registerPendingHotkeys() {
	hkMu.Lock()
	list := hkPending
	hkMu.Unlock()
	for i := range hkActive {
		pUnregisterHotKey.Call(trayHwnd, uintptr(i+1))
	}
	hkActive = nil
	failed := []string{}
	for _, h := range list {
		mods, vk, ok := parseKeys(h.Keys)
		if !ok {
			failed = append(failed, h.Keys)
			continue
		}
		id := len(hkActive) + 1
		r, _, _ := pRegisterHotKey.Call(trayHwnd, uintptr(id), uintptr(mods|0x4000), uintptr(vk)) // MOD_NOREPEAT
		if r == 0 {
			failed = append(failed, h.Keys)
			hkActive = append(hkActive, Hotkey{}) // kimlik sırası korunsun
			continue
		}
		hkActive = append(hkActive, h)
	}
	n := 0
	for _, h := range hkActive {
		if h.Keys != "" {
			n++
		}
	}
	hotkeyStatus(failed, n, true)
}

func onHotkey(id uintptr) {
	i := int(id) - 1
	if i < 0 || i >= len(hkActive) || hkActive[i].Keys == "" {
		return
	}
	h := hkActive[i]
	go doTrigger(h.Kind, h.ID)
}
