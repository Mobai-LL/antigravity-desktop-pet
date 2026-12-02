import { spawn, type ChildProcess } from 'node:child_process';

/**
 * Low-overhead Windows fullscreen detector (games / fullscreen video players).
 * Spawns ONE persistent hidden PowerShell worker that compiles the tiny Win32
 * SHQueryUserNotificationState wrapper once at startup and prints 0/1 only when
 * fullscreen state changes — avoiding per-tick process spawn & C# JIT CPU cost.
 */
export class FullscreenMonitor {
  private proc: ChildProcess | null = null;
  private lastState = false;
  private stopped = true;

  constructor(private readonly onChange: (isFullscreen: boolean) => void) {}

  start(): void {
    if (this.proc || process.platform !== 'win32') return;
    this.stopped = false;

    const psScript = `
Add-Type @"
using System;
using System.Runtime.InteropServices;
public class FsCheck {
  [DllImport("shell32.dll")] public static extern int SHQueryUserNotificationState(out int state);
}
"@
$prev = -1
while ($true) {
  $s = 0
  [FsCheck]::SHQueryUserNotificationState([ref]$s) | Out-Null
  # Only hide for true exclusive D3D fullscreen (3) or presentation mode (4).
  # Do NOT hide on QUNS_BUSY (2), which Windows 11 frequently triggers for normal maximized/borderless apps.
  $fs = if ($s -eq 3 -or $s -eq 4) { 1 } else { 0 }
  if ($fs -ne $prev) {
    $prev = $fs
    [Console]::Out.WriteLine($fs)
    [Console]::Out.Flush()
  }
  Start-Sleep -Seconds 3
}
`.trim();

    try {
      const child = spawn(
        'powershell.exe',
        ['-NoProfile', '-NonInteractive', '-WindowStyle', 'Hidden', '-Command', psScript],
        { windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'] }
      );
      this.proc = child;

      let buf = '';
      child.stdout?.setEncoding('utf8');
      child.stdout?.on('data', (chunk: string) => {
        if (this.proc !== child) return;
        buf += chunk;
        const lines = buf.split(/\r?\n/);
        buf = lines.pop() ?? '';
        for (const raw of lines) {
          const val = raw.trim();
          if (val !== '0' && val !== '1') continue;
          this.updateState(val === '1');
        }
      });

      const clearMonitor = () => {
        if (this.proc === child) {
          this.proc = null;
          this.updateState(false);
        }
      };
      child.once('close', clearMonitor);
      child.once('error', clearMonitor);
    } catch {
      this.proc = null;
    }
  }

  private updateState(isFullscreen: boolean): void {
    if (this.lastState === isFullscreen) return;
    this.lastState = isFullscreen;
    this.onChange(isFullscreen);
  }

  stop(): void {
    this.stopped = true;
    if (this.proc) {
      try {
        this.proc.kill();
      } catch {
        // ignore
      }
      this.proc = null;
    }
    this.updateState(false);
  }

  isRunning(): boolean {
    return !this.stopped && this.proc !== null;
  }
}
