//go:build !windows

package main

import (
	"fmt"
	"os"
	"os/exec"
	"os/signal"
)

func runTray(_ bool) {
	fmt.Println("Ayarlar:", baseURL+"/ayarlar")
	fmt.Println("OBS adresi:", baseURL+"/overlay")
	c := make(chan os.Signal, 1)
	signal.Notify(c, os.Interrupt)
	<-c
}

func openURL(u string)  { _ = exec.Command("xdg-open", u).Start() }
func openPath(p string) { _ = exec.Command("xdg-open", p).Start() }

func fatal(msg string) {
	fmt.Fprintln(os.Stderr, appName+": "+msg)
	os.Exit(1)
}

func openPanel() { openURL(baseURL + "/ayarlar") }

func quitApp() { os.Exit(0) }
