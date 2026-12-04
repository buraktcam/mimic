package main

import (
	"encoding/json"
	"strings"
)

type Hotkey struct {
	Keys string `json:"keys"` // ör. "Ctrl+Alt+1"
	Kind string `json:"kind"` // expression | action | motion | character
	ID   string `json:"id"`
}

type parsedKey struct {
	mods uint32
	vk   uint32
	hk   Hotkey
}

func parseHotkeys(settings []byte) []Hotkey {
	var s struct {
		Hotkeys []Hotkey `json:"hotkeys"`
	}
	json.Unmarshal(settings, &s)
	return s.Hotkeys
}

// "Ctrl+Alt+F5" → Windows değiştirici + sanal tuş kodu
func parseKeys(keys string) (mods, vk uint32, ok bool) {
	for _, p := range strings.Split(keys, "+") {
		t := strings.ToLower(strings.TrimSpace(p))
		switch t {
		case "ctrl", "control":
			mods |= 0x2
		case "alt":
			mods |= 0x1
		case "shift":
			mods |= 0x4
		case "win", "meta":
			mods |= 0x8
		case "":
		default:
			if vk != 0 {
				return 0, 0, false
			}
			vk = vkCode(t)
			if vk == 0 {
				return 0, 0, false
			}
		}
	}
	return mods, vk, vk != 0
}

func vkCode(t string) uint32 {
	if len(t) == 1 {
		c := t[0]
		if c >= 'a' && c <= 'z' {
			return uint32(c - 'a' + 'A')
		}
		if c >= '0' && c <= '9' {
			return uint32(c)
		}
	}
	if strings.HasPrefix(t, "f") && len(t) <= 3 {
		n := 0
		for _, c := range t[1:] {
			if c < '0' || c > '9' {
				n = -1
				break
			}
			n = n*10 + int(c-'0')
		}
		if n >= 1 && n <= 24 {
			return uint32(0x70 + n - 1)
		}
	}
	if strings.HasPrefix(t, "num") && len(t) == 4 && t[3] >= '0' && t[3] <= '9' {
		return uint32(0x60 + int(t[3]-'0'))
	}
	m := map[string]uint32{"space": 0x20, "enter": 0x0D, "tab": 0x09, "pageup": 0x21, "pagedown": 0x22, "end": 0x23, "home": 0x24,
		"left": 0x25, "up": 0x26, "right": 0x27, "down": 0x28, "insert": 0x2D, "delete": 0x2E, "minus": 0xBD, "equal": 0xBB,
		"comma": 0xBC, "period": 0xBE, "pause": 0x13, "scrolllock": 0x91, "numadd": 0x6B, "numsub": 0x6D, "nummul": 0x6A, "numdiv": 0x6F}
	return m[t]
}

var lastHotkeyStatus []byte

func hotkeyStatus(failed []string, active int, supported bool) {
	b := mustJSON(map[string]any{"type": "hotkeys", "failed": failed, "active": active, "supported": supported})
	H.mu.Lock()
	lastHotkeyStatus = b
	H.mu.Unlock()
	H.send("settings", b)
}
