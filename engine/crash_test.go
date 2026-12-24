package mtorrent

import (
	"strings"
	"testing"
)

func TestGuardRecovers(t *testing.T) {
	dir := t.TempDir()
	setupCrashLog(dir)
	func() { defer guard("X"); var m map[string]int; m["a"] = 1 }()
	if !strings.Contains(CrashLog(dir), "recovered panic in X") {
		t.Fatal("not logged")
	}
	if Pause() {
		t.Fatal("pause on stopped engine")
	}
	ClearCrashLog(dir)
	if CrashLog(dir) != "" {
		t.Fatal("not cleared")
	}
}
