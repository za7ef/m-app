package mtorrent

// Crash logging. Uncaught Go panics in any goroutine kill the whole app, so:
//   - debug.SetCrashOutput copies the fatal traceback of any unrecovered panic to <cache>/.crash.log;
//   - every function the app calls is wrapped with guard(), which recovers a panic, records it and returns
//     zero values instead of crashing.
// The app shows the file in Settings so the next crash comes with a reason.

import (
	"fmt"
	"os"
	"path/filepath"
	"runtime/debug"
	"sync"
	"time"
)

var (
	crashOnce sync.Once
	crashFile string
)

func crashPath(dir string) string { return filepath.Join(dir, ".crash.log") }

func setupCrashLog(dir string) {
	crashOnce.Do(func() {
		crashFile = crashPath(dir)
		trimCrashLog(crashFile)
		if f, err := os.OpenFile(crashFile, os.O_CREATE|os.O_WRONLY|os.O_APPEND, 0o644); err == nil {
			debug.SetCrashOutput(f, debug.CrashOptions{}) // f stays open on purpose for the life of the process
		}
	})
}

// keep the file small: only the last ~64 KB
func trimCrashLog(p string) {
	b, err := os.ReadFile(p)
	if err != nil || len(b) <= 64<<10 {
		return
	}
	os.WriteFile(p, b[len(b)-(64<<10):], 0o644)
}

func logCrash(where string, v any) {
	if crashFile == "" {
		return
	}
	f, err := os.OpenFile(crashFile, os.O_CREATE|os.O_WRONLY|os.O_APPEND, 0o644)
	if err != nil {
		return
	}
	defer f.Close()
	fmt.Fprintf(f, "\n=== %s recovered panic in %s: %v\n%s\n", time.Now().Format(time.RFC3339), where, v, debug.Stack())
}

// guard must be deferred directly: defer guard("Stats").
func guard(where string) {
	if r := recover(); r != nil {
		logCrash(where, r)
	}
}

// CrashLog returns the engine's crash log ("" when there is none). dir is the cache directory.
func CrashLog(dir string) string {
	b, err := os.ReadFile(crashPath(dir))
	if err != nil {
		return ""
	}
	return string(b)
}

// ClearCrashLog empties the log.
func ClearCrashLog(dir string) {
	os.Truncate(crashPath(dir), 0)
}

// Pause shuts the engine down cleanly when the app goes to the background and nothing needs it there, so iOS
// never suspends it with live sockets (which then die and used to be revived in a race on return). Downloads keep
// it running. Returns true when it stopped. Start() afterwards brings it back (new port and secret).
func Pause() bool {
	defer guard("Pause")
	mu.Lock()
	busy := len(downloads) > 0
	running := client != nil
	mu.Unlock()
	if busy || !running {
		return false
	}
	Stop()
	return true
}
