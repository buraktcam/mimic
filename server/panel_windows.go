package main

import (
	"os"
	"os/exec"
	"path/filepath"
	"syscall"
)

// openPanel: paneli varsayılan tarayıcıda açar
// (Edge ya da Chrome "uygulama modu"). Bulunamazsa varsayılan tarayıcıda açar.
func openPanel() { openURL(baseURL + "/ayarlar") }

// openAppWindow: paneli adres çubuğu olmayan ayrı pencerede açar (şimdilik kullanılmıyor)
func openAppWindow() {
	u := baseURL + "/ayarlar"
	var cands []string
	for _, env := range []string{"ProgramFiles(x86)", "ProgramFiles", "LocalAppData"} {
		b := os.Getenv(env)
		if b == "" {
			continue
		}
		cands = append(cands,
			filepath.Join(b, "Microsoft", "Edge", "Application", "msedge.exe"),
			filepath.Join(b, "Google", "Chrome", "Application", "chrome.exe"))
	}
	for _, p := range cands {
		if _, err := os.Stat(p); err != nil {
			continue
		}
		cmd := exec.Command(p, "--app="+u, "--window-size=1360,900")
		cmd.SysProcAttr = &syscall.SysProcAttr{HideWindow: false}
		if err := cmd.Start(); err == nil {
			go cmd.Wait()
			return
		}
	}
	openURL(u)
}
