//go:build windows

// Dış kütüphane kullanmadan Win32 sistem tepsisi simgesi.
package main

import (
	_ "embed"
	"os"
	"runtime"
	"syscall"
	"unsafe"
)

//go:embed assets/icon32.dib
var icon32 []byte

//go:embed assets/icon16.dib
var icon16 []byte

var (
	user32   = syscall.NewLazyDLL("user32.dll")
	shell32  = syscall.NewLazyDLL("shell32.dll")
	kernel32 = syscall.NewLazyDLL("kernel32.dll")
	advapi32 = syscall.NewLazyDLL("advapi32.dll")

	pRegisterClassExW         = user32.NewProc("RegisterClassExW")
	pCreateWindowExW          = user32.NewProc("CreateWindowExW")
	pDefWindowProcW           = user32.NewProc("DefWindowProcW")
	pGetMessageW              = user32.NewProc("GetMessageW")
	pTranslateMessage         = user32.NewProc("TranslateMessage")
	pDispatchMessageW         = user32.NewProc("DispatchMessageW")
	pPostQuitMessage          = user32.NewProc("PostQuitMessage")
	pPostMessageW             = user32.NewProc("PostMessageW")
	pCreatePopupMenu          = user32.NewProc("CreatePopupMenu")
	pAppendMenuW              = user32.NewProc("AppendMenuW")
	pTrackPopupMenu           = user32.NewProc("TrackPopupMenu")
	pDestroyMenu              = user32.NewProc("DestroyMenu")
	pGetCursorPos             = user32.NewProc("GetCursorPos")
	pSetForegroundWindow      = user32.NewProc("SetForegroundWindow")
	pCreateIconFromResourceEx = user32.NewProc("CreateIconFromResourceEx")
	pGetSystemMetrics         = user32.NewProc("GetSystemMetrics")
	pRegisterWindowMessageW   = user32.NewProc("RegisterWindowMessageW")
	pMessageBoxW              = user32.NewProc("MessageBoxW")
	pOpenClipboard            = user32.NewProc("OpenClipboard")
	pEmptyClipboard           = user32.NewProc("EmptyClipboard")
	pSetClipboardData         = user32.NewProc("SetClipboardData")
	pCloseClipboard           = user32.NewProc("CloseClipboard")
	pShellNotifyIconW         = shell32.NewProc("Shell_NotifyIconW")
	pShellExecuteW            = shell32.NewProc("ShellExecuteW")
	pGetModuleHandleW         = kernel32.NewProc("GetModuleHandleW")
	pGlobalAlloc              = kernel32.NewProc("GlobalAlloc")
	pGlobalLock               = kernel32.NewProc("GlobalLock")
	pGlobalUnlock             = kernel32.NewProc("GlobalUnlock")
	pRegOpenKeyExW            = advapi32.NewProc("RegOpenKeyExW")
	pRegSetValueExW           = advapi32.NewProc("RegSetValueExW")
	pRegDeleteValueW          = advapi32.NewProc("RegDeleteValueW")
	pRegQueryValueExW         = advapi32.NewProc("RegQueryValueExW")
	pRegCloseKey              = advapi32.NewProc("RegCloseKey")
)

const (
	wmDestroy    = 0x0002
	wmCommand    = 0x0111
	wmNull       = 0x0000
	wmLButtonUp  = 0x0202
	wmRButtonUp  = 0x0205
	wmContextMnu = 0x007B
	wmTray       = 0x8001 // WM_APP+1

	nimAdd    = 0
	nimModify = 1
	nimDelete = 2
	nifMsg    = 1
	nifIcon   = 2
	nifTip    = 4

	mfString    = 0x0
	mfChecked   = 0x8
	mfSeparator = 0x800

	tpmRightButton = 0x2
	tpmReturnCmd   = 0x100
	tpmNoNotify    = 0x80
)

const (
	idOpen = iota + 1
	idCopy
	idFolder
	idAutostart
	idQuit
)

type wndClassEx struct {
	CbSize        uint32
	Style         uint32
	LpfnWndProc   uintptr
	CbClsExtra    int32
	CbWndExtra    int32
	HInstance     uintptr
	HIcon         uintptr
	HCursor       uintptr
	HbrBackground uintptr
	LpszMenuName  *uint16
	LpszClassName *uint16
	HIconSm       uintptr
}

type notifyIconData struct {
	CbSize           uint32
	HWnd             uintptr
	UID              uint32
	UFlags           uint32
	UCallbackMessage uint32
	HIcon            uintptr
	SzTip            [128]uint16
	DwState          uint32
	DwStateMask      uint32
	SzInfo           [256]uint16
	UVersion         uint32
	SzInfoTitle      [64]uint16
	DwInfoFlags      uint32
	GuidItem         [16]byte
	HBalloonIcon     uintptr
}

type point struct{ X, Y int32 }

type msgT struct {
	Hwnd    uintptr
	Message uint32
	WParam  uintptr
	LParam  uintptr
	Time    uint32
	Pt      point
	Private uint32
}

var (
	trayHwnd        uintptr
	trayNid         notifyIconData
	taskbarCreated  uintptr
	wndProcCallback = syscall.NewCallback(wndProc)
)

func u16(s string) *uint16 { p, _ := syscall.UTF16PtrFromString(s); return p }

func fatal(msg string) {
	pMessageBoxW.Call(0, uintptr(unsafe.Pointer(u16(msg))), uintptr(unsafe.Pointer(u16(appName))), 0x10)
	os.Exit(1)
}

func shellOpen(target string) {
	pShellExecuteW.Call(0, uintptr(unsafe.Pointer(u16("open"))), uintptr(unsafe.Pointer(u16(target))), 0, 0, 1)
}

func openURL(u string)  { shellOpen(u) }
func openPath(p string) { shellOpen(p) }

func loadIcon() uintptr {
	small, _, _ := pGetSystemMetrics.Call(49) // SM_CXSMICON
	data, sz := icon16, 16
	if small > 20 {
		data, sz = icon32, 32
	}
	h, _, _ := pCreateIconFromResourceEx.Call(uintptr(unsafe.Pointer(&data[0])), uintptr(len(data)), 1, 0x00030000, uintptr(sz), uintptr(sz), 0)
	return h
}

func addTrayIcon() {
	trayNid = notifyIconData{}
	trayNid.CbSize = uint32(unsafe.Sizeof(trayNid))
	trayNid.HWnd = trayHwnd
	trayNid.UID = 1
	trayNid.UFlags = nifMsg | nifIcon | nifTip
	trayNid.UCallbackMessage = wmTray
	trayNid.HIcon = loadIcon()
	tip, _ := syscall.UTF16FromString(appName + " – çalışıyor")
	copy(trayNid.SzTip[:len(trayNid.SzTip)-1], tip)
	pShellNotifyIconW.Call(nimAdd, uintptr(unsafe.Pointer(&trayNid)))
}

func removeTrayIcon() { pShellNotifyIconW.Call(nimDelete, uintptr(unsafe.Pointer(&trayNid))) }

func showMenu() {
	m, _, _ := pCreatePopupMenu.Call()
	add := func(flags uintptr, id uintptr, text string) {
		pAppendMenuW.Call(m, flags, id, uintptr(unsafe.Pointer(u16(text))))
	}
	add(mfString|0x1, 0, "mimic by buto")
	add(mfSeparator, 0, "")
	add(mfString, idOpen, "Paneli aç")
	add(mfString, idCopy, "OBS adresini kopyala")
	add(mfString, idFolder, "Karakter klasörünü aç")
	add(mfSeparator, 0, "")
	f := uintptr(mfString)
	if autostartEnabled() {
		f |= mfChecked
	}
	add(f, idAutostart, "Windows açılışında başlat")
	add(mfSeparator, 0, "")
	add(mfString, idQuit, "Çıkış")

	var pt point
	pGetCursorPos.Call(uintptr(unsafe.Pointer(&pt)))
	pSetForegroundWindow.Call(trayHwnd)
	cmd, _, _ := pTrackPopupMenu.Call(m, tpmRightButton|tpmReturnCmd|tpmNoNotify, uintptr(pt.X), uintptr(pt.Y), 0, trayHwnd, 0)
	pPostMessageW.Call(trayHwnd, wmNull, 0, 0)
	pDestroyMenu.Call(m)
	handleCmd(cmd)
}

func handleCmd(cmd uintptr) {
	switch cmd {
	case idOpen:
		openPanel()
	case idCopy:
		copyToClipboard(baseURL + "/overlay")
	case idFolder:
		openPath(charDir)
	case idAutostart:
		setAutostart(!autostartEnabled())
	case idQuit:
		removeTrayIcon()
		pPostQuitMessage.Call(0)
	}
}

func wndProc(hwnd, msg, wparam, lparam uintptr) uintptr {
	switch {
	case msg == wmTray:
		switch lparam & 0xFFFF {
		case wmLButtonUp:
			openPanel()
		case wmRButtonUp, wmContextMnu:
			showMenu()
		}
		return 0
	case msg == wmHotkey:
		onHotkey(wparam)
		return 0
	case msg == wmApplyHotkeys:
		registerPendingHotkeys()
		return 0
	case msg == wmQuit:
		removeTrayIcon()
		pPostQuitMessage.Call(0)
		return 0
	case taskbarCreated != 0 && msg == taskbarCreated:
		addTrayIcon() // Gezgin yeniden başladıysa simgeyi geri ekle
		return 0
	case msg == wmDestroy:
		removeTrayIcon()
		pPostQuitMessage.Call(0)
		return 0
	}
	r, _, _ := pDefWindowProcW.Call(hwnd, msg, wparam, lparam)
	return r
}

func copyToClipboard(s string) {
	text, _ := syscall.UTF16FromString(s)
	size := uintptr(len(text) * 2)
	h, _, _ := pGlobalAlloc.Call(0x0002, size) // GMEM_MOVEABLE
	if h == 0 {
		return
	}
	p, _, _ := pGlobalLock.Call(h)
	if p == 0 {
		return
	}
	dst := unsafe.Slice((*uint16)(unsafe.Pointer(p)), len(text))
	copy(dst, text)
	pGlobalUnlock.Call(h)
	if r, _, _ := pOpenClipboard.Call(trayHwnd); r == 0 {
		return
	}
	pEmptyClipboard.Call()
	pSetClipboardData.Call(13, h) // CF_UNICODETEXT
	pCloseClipboard.Call()
}

// ---------------------------------------------------------------- autostart

const runKey = `Software\Microsoft\Windows\CurrentVersion\Run`
const runValue = "mimic"
const oldRunValue = "ChibiTuber" // önceki sürümün kaydı

// Eski adla "Windows açılışında başlat" açıksa yeni ada ve bu exe'ye taşı
func migrateAutostart() {
	var k uintptr
	if r, _, _ := pRegOpenKeyExW.Call(hkcu, uintptr(unsafe.Pointer(u16(runKey))), 0, 0x1|0x2, uintptr(unsafe.Pointer(&k))); r != 0 {
		return
	}
	r, _, _ := pRegQueryValueExW.Call(k, uintptr(unsafe.Pointer(u16(oldRunValue))), 0, 0, 0, 0)
	if r == 0 {
		pRegDeleteValueW.Call(k, uintptr(unsafe.Pointer(u16(oldRunValue))))
	}
	pRegCloseKey.Call(k)
	if r == 0 {
		setAutostart(true)
	}
}

const hkcu = 0x80000001

func autostartEnabled() bool {
	var k uintptr
	if r, _, _ := pRegOpenKeyExW.Call(hkcu, uintptr(unsafe.Pointer(u16(runKey))), 0, 0x1, uintptr(unsafe.Pointer(&k))); r != 0 {
		return false
	}
	defer pRegCloseKey.Call(k)
	r, _, _ := pRegQueryValueExW.Call(k, uintptr(unsafe.Pointer(u16(runValue))), 0, 0, 0, 0)
	return r == 0
}

func setAutostart(on bool) {
	var k uintptr
	if r, _, _ := pRegOpenKeyExW.Call(hkcu, uintptr(unsafe.Pointer(u16(runKey))), 0, 0x2, uintptr(unsafe.Pointer(&k))); r != 0 {
		return
	}
	defer pRegCloseKey.Call(k)
	if !on {
		pRegDeleteValueW.Call(k, uintptr(unsafe.Pointer(u16(runValue))))
		return
	}
	exe, err := os.Executable()
	if err != nil {
		return
	}
	val, _ := syscall.UTF16FromString(`"` + exe + `"`)
	pRegSetValueExW.Call(k, uintptr(unsafe.Pointer(u16(runValue))), 0, 1, uintptr(unsafe.Pointer(&val[0])), uintptr(len(val)*2))
}

// ---------------------------------------------------------------- main loop

func runTray(noTray bool) {
	runtime.LockOSThread()
	hInst, _, _ := pGetModuleHandleW.Call(0)
	cls := u16("MimicTray")
	wc := wndClassEx{LpfnWndProc: wndProcCallback, HInstance: hInst, LpszClassName: cls}
	wc.CbSize = uint32(unsafe.Sizeof(wc))
	pRegisterClassExW.Call(uintptr(unsafe.Pointer(&wc)))
	trayHwnd, _, _ = pCreateWindowExW.Call(0, uintptr(unsafe.Pointer(cls)), uintptr(unsafe.Pointer(u16(appName))),
		0, 0, 0, 0, 0, 0, 0, hInst, 0)
	if trayHwnd == 0 {
		fatal("Sistem tepsisi penceresi oluşturulamadı.")
	}
	taskbarCreated, _, _ = pRegisterWindowMessageW.Call(uintptr(unsafe.Pointer(u16("TaskbarCreated"))))
	if !noTray {
		addTrayIcon()
	}
	registerPendingHotkeys()
	migrateAutostart()
	var m msgT
	for {
		r, _, _ := pGetMessageW.Call(uintptr(unsafe.Pointer(&m)), 0, 0, 0)
		if int32(r) <= 0 {
			break
		}
		pTranslateMessage.Call(uintptr(unsafe.Pointer(&m)))
		pDispatchMessageW.Call(uintptr(unsafe.Pointer(&m)))
	}
	removeTrayIcon()
	os.Exit(0)
}

const wmQuit = 0x8003 // WM_APP+3: güncelleme sonrası kapan

// quitApp: tepsi iş parçacığına kapanma mesajı gönderir (herhangi bir iş parçacığından çağrılabilir)
func quitApp() {
	if trayHwnd != 0 {
		pPostMessageW.Call(trayHwnd, wmQuit, 0, 0)
		return
	}
	os.Exit(0)
}
