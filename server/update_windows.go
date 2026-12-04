package main

import (
	"os"
	"os/exec"
	"path/filepath"
	"time"
)

// Windows çalışan exe'nin üzerine yazmaya izin vermez ama adını değiştirmeye
// izin verir: eskisi mimic.eski.exe olur, yenisi yerine geçer, yeni süreç
// başlar, bu süreç kapanır. Yeni süreç açılışta eski dosyayı siler.
func swapAndRestart(exe, tmp string) error {
	old := filepath.Join(filepath.Dir(exe), "mimic.eski.exe")
	os.Remove(old)
	if err := os.Rename(exe, old); err != nil {
		return err
	}
	if err := os.Rename(tmp, exe); err != nil {
		os.Rename(old, exe)
		return err
	}
	shutdownServer()
	cmd := exec.Command(exe, "-after-update")
	cmd.Dir = filepath.Dir(exe)
	if err := cmd.Start(); err != nil {
		os.Rename(exe, tmp)
		os.Rename(old, exe)
		return err
	}
	go func() { time.Sleep(300 * time.Millisecond); quitApp() }()
	return nil
}

func cleanupOldExe() {
	exe, err := os.Executable()
	if err != nil {
		return
	}
	old := filepath.Join(filepath.Dir(exe), "mimic.eski.exe")
	for i := 0; i < 20; i++ {
		if err := os.Remove(old); err == nil || os.IsNotExist(err) {
			return
		}
		time.Sleep(500 * time.Millisecond)
	}
}
