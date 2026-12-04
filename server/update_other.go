//go:build !windows

package main

import "errors"

func swapAndRestart(exe, tmp string) error {
	return errors.New("otomatik değiştirme yalnızca Windows'ta; yeni dosya: " + tmp)
}

func cleanupOldExe() {}
