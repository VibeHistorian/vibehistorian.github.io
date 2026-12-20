//go:build !bindings

package main

import (
	"context"
	"fmt"
	"io"
	"log"
	"os"
	"os/exec"
	"path/filepath"
	"runtime/debug"
	"strconv"
	"strings"
	"sync/atomic"
	"syscall"
	"time"

	"github.com/wailsapp/wails/v2/pkg/logger"
	"github.com/wailsapp/wails/v2/pkg/options"
	wailsruntime "github.com/wailsapp/wails/v2/pkg/runtime"
	"golang.org/x/sys/windows"
)

const monitorArg = "--vc-crash-monitor"

// Set once before Wails starts dispatching native requests.
var crashDirectory string

// Only recover at isolated operations whose deferred cleanup has run.
// Never resume the application after a panic in the main event loop.
func recoverOperation(operation string, ok *bool, err *error) {
	if cause := recover(); cause != nil {
		*ok = false
		*err = fmt.Errorf("%s failed unexpectedly", operation)
		detail := fmt.Sprintf("%v: %v\n%s", *err, cause, debug.Stack())
		log.Print(detail)
		writeCrashLog(crashDirectory, detail)
	}
}

type desktopLogger struct {
	logger.Logger
	directory string
	ctx       atomic.Pointer[context.Context]
	prompting atomic.Bool
}

func installCrashReporting(opts *options.App, executable, directory string) {
	crashDirectory = directory
	l := &desktopLogger{Logger: logger.NewDefaultLogger(), directory: directory}
	opts.Logger = l
	startup := opts.OnStartup
	opts.OnStartup = func(ctx context.Context) {
		l.ctx.Store(&ctx)
		if startup != nil {
			startup(ctx)
		}
	}
	if err := startMonitor(executable, directory); err != nil {
		log.Printf("Crash reporting unavailable: %v", err)
	}
}

func (l *desktopLogger) offerReload() {
	defer l.prompting.Store(false)
	ctx := l.ctx.Load()
	if ctx == nil {
		return
	}
	title, _ := windows.UTF16PtrFromString("VibeComposer")
	prompt, _ := windows.UTF16PtrFromString("The WebView2 renderer stopped. Reload VibeComposer? Unsaved edits may be lost.")
	choice, _ := windows.MessageBox(windows.HWND(midiDragWindow.Load()), prompt, title, windows.MB_YESNO|windows.MB_ICONWARNING)
	const idYes = 6
	if choice == idYes && (*ctx).Err() == nil {
		wailsruntime.WindowReloadApp(*ctx)
	}
}

func (l *desktopLogger) Print(message string) { log.Print(message) }

func (l *desktopLogger) Error(message string) {
	// Wails 2.16 spells WebView2 as WebVie2w in ProcessFailedCallback.
	message = strings.Replace(message, "WebVie2wProcess", "WebView2Process", 1)
	var kind int
	if _, err := fmt.Sscanf(message, "WebView2Process failed with kind %d", &kind); err == nil {
		labels := []string{"browser exited", "renderer exited", "renderer unresponsive", "frame renderer exited", "utility exited", "sandbox helper exited", "GPU exited", "plugin exited", "plugin broker exited"}
		if kind >= 0 && kind < len(labels) {
			message += " (" + labels[kind] + ")"
		}
		if kind == 1 && l.prompting.CompareAndSwap(false, true) {
			go l.offerReload()
		}
		writeCrashLog(l.directory, message)
	} else if strings.HasPrefix(message, "VC frontend failure:") {
		writeCrashLog(l.directory, message)
	}
	log.Print(message)
}

func (l *desktopLogger) Fatal(message string) {
	log.Fatal(message)
}

func writeCrashLog(directory, details string) {
	now := time.Now()
	path := filepath.Join(directory, now.Format("2006-01-02-150405.000000000")+"-vc-crash.log")
	f, err := os.OpenFile(path, os.O_CREATE|os.O_EXCL|os.O_WRONLY, 0600)
	if err != nil {
		return
	}
	defer f.Close()
	fmt.Fprintf(f, "VibeComposer %s | %s\n%s\n", NewApp().GetAppInfo().Version, now.Format(time.RFC3339Nano), details)
}

// Give the monitor a waitable handle before starting Wails. A PID lookup in
// the child can race a startup crash. The handle has no termination rights.
func startMonitor(executable, directory string) error {
	var parent windows.Handle
	current := windows.CurrentProcess()
	if err := windows.DuplicateHandle(current, current, current, &parent,
		windows.SYNCHRONIZE|windows.PROCESS_QUERY_LIMITED_INFORMATION, true, 0); err != nil {
		return err
	}
	defer windows.CloseHandle(parent)
	r, w, err := os.Pipe()
	if err != nil {
		return err
	}
	defer r.Close()
	cmd := exec.Command(executable, monitorArg, strconv.FormatUint(uint64(parent), 10))
	cmd.Dir = directory
	cmd.Stdin = r
	cmd.SysProcAttr = &syscall.SysProcAttr{HideWindow: true, AdditionalInheritedHandles: []syscall.Handle{syscall.Handle(parent)}}
	if err := cmd.Start(); err != nil {
		w.Close()
		return err
	}
	cmd.Process.Release()
	// Keep the pipe open until OS teardown, including log.Fatal and runtime panics.
	log.SetOutput(io.MultiWriter(w, log.Writer()))
	// go-webview2 prints fatal errors with fmt.Printf before os.Exit.
	if h, err := windows.GetStdHandle(windows.STD_OUTPUT_HANDLE); err != nil || h == 0 {
		os.Stdout = w
	}
	return debug.SetCrashOutput(w, debug.CrashOptions{})
}

func monitorExit(handle string) {
	value, err := strconv.ParseUint(handle, 10, 64)
	if err != nil {
		return
	}
	parent := windows.Handle(value)
	defer windows.CloseHandle(parent)
	// Drain continuously so even a long Go traceback cannot block a dying process.
	const limit = 128 << 10
	var tail []byte
	buf := make([]byte, 8192)
	for {
		n, err := os.Stdin.Read(buf)
		tail = append(tail, buf[:n]...)
		if len(tail) > limit {
			tail = tail[len(tail)-limit:]
		}
		if err != nil {
			break
		}
	}
	if _, err := windows.WaitForSingleObject(parent, windows.INFINITE); err != nil {
		return
	}
	var code uint32
	if windows.GetExitCodeProcess(parent, &code) != nil || code == 0 {
		return
	}
	reason := map[uint32]string{
		1: "fatal error or external termination", 2: "possible Go panic or runtime failure",
		0xc0000005: "access violation", 0xc00000fd: "stack overflow", 0xc0000374: "heap corruption",
		0xc0000409: "Windows fast fail", 0xc000001d: "illegal instruction", 0xc0000094: "integer divide by zero",
	}[code]
	if reason == "" {
		reason = "unknown cause"
	}
	writeCrashLog(".", fmt.Sprintf("Unexpected exit 0x%08X (%s)\nRecent diagnostics:\n%s", code, reason, tail))
}
