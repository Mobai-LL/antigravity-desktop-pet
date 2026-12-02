import { execFile } from 'node:child_process';
import path from 'node:path';
import { promisify } from 'node:util';
import { app, shell } from 'electron';
import type { ConversationFocusTarget } from '@agpet/core';

const exec = promisify(execFile);
const focusScript = String.raw`
$ErrorActionPreference = 'Stop'
Add-Type @"
using System;
using System.Collections.Generic;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;

public static class AntigravityFocus {
  public class Window {
    public IntPtr Handle;
    public string Title;
  }

  private delegate bool EnumProc(IntPtr handle, IntPtr state);
  [DllImport("user32.dll")] private static extern bool EnumWindows(EnumProc callback, IntPtr state);
  [DllImport("user32.dll")] private static extern uint GetWindowThreadProcessId(IntPtr handle, out uint pid);
  [DllImport("user32.dll")] private static extern bool IsWindowVisible(IntPtr handle);
  [DllImport("user32.dll")] private static extern bool IsIconic(IntPtr handle);
  [DllImport("user32.dll")] private static extern IntPtr GetWindow(IntPtr handle, uint command);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] private static extern int GetWindowText(IntPtr handle, StringBuilder title, int length);
  [DllImport("user32.dll")] private static extern IntPtr GetForegroundWindow();
  [DllImport("kernel32.dll")] private static extern uint GetCurrentThreadId();
  [DllImport("user32.dll")] private static extern bool AttachThreadInput(uint from, uint to, bool attach);
  [DllImport("user32.dll")] private static extern bool ShowWindowAsync(IntPtr handle, int command);
  [DllImport("user32.dll")] private static extern bool SetForegroundWindow(IntPtr handle);

  public static Window[] List(uint[] pids) {
    var owners = new HashSet<uint>(pids);
    var windows = new List<Window>();
    EnumWindows((handle, state) => {
      uint pid;
      GetWindowThreadProcessId(handle, out pid);
      if (!owners.Contains(pid) || GetWindow(handle, 4) != IntPtr.Zero ||
          (!IsWindowVisible(handle) && !IsIconic(handle))) return true;
      var title = new StringBuilder(1024);
      if (GetWindowText(handle, title, title.Capacity) > 0) {
        windows.Add(new Window { Handle = handle, Title = title.ToString() });
      }
      return true;
    }, IntPtr.Zero);
    return windows.ToArray();
  }

  private static bool WaitForForeground(IntPtr handle) {
    for (int attempt = 0; attempt < 8; attempt++) {
      if (GetForegroundWindow() == handle && !IsIconic(handle)) return true;
      Thread.Sleep(25);
    }
    return false;
  }

  public static bool Activate(IntPtr handle) {
    if (IsIconic(handle)) ShowWindowAsync(handle, 9);
    SetForegroundWindow(handle);
    if (WaitForForeground(handle)) return true;
    uint pid;
    uint currentThread = GetCurrentThreadId();
    uint foregroundThread = GetWindowThreadProcessId(GetForegroundWindow(), out pid);
    uint targetThread = GetWindowThreadProcessId(handle, out pid);
    bool foregroundAttached = foregroundThread != 0 && foregroundThread != currentThread &&
        AttachThreadInput(currentThread, foregroundThread, true);
    bool targetAttached = targetThread != 0 && targetThread != currentThread &&
        targetThread != foregroundThread && AttachThreadInput(currentThread, targetThread, true);
    try {
      SetForegroundWindow(handle);
      return WaitForForeground(handle);
    } finally {
      if (targetAttached) AttachThreadInput(currentThread, targetThread, false);
      if (foregroundAttached) AttachThreadInput(currentThread, foregroundThread, false);
    }
  }
}
"@

function Trim-TaskTitle([string] $title) {
  return ($title -replace '\s+[-\u2013\u2014|]\s+(Google )?Antigravity( IDE)?$', '').Trim()
}

$pids = @(Get-Process -Name 'Antigravity', 'Antigravity IDE', 'Antigravity-IDE' -ErrorAction SilentlyContinue |
  ForEach-Object { [uint32]$_.Id })
if (!$pids.Count) { exit 2 }
$windows = @([AntigravityFocus]::List([uint32[]]$pids))
if (!$windows.Count) { exit 2 }
$taskTitle = Trim-TaskTitle $target.title
$workspaceName = $target.workspaceName
$selected = $windows[0]
$bestScore = 0
foreach ($window in $windows) {
  $title = Trim-TaskTitle $window.Title
  $score = 0
  if ($workspaceName -and $title -match ('(^|\s|[\\/])' + [regex]::Escape($workspaceName) + '($|\s|[\\/])')) { $score = 1 }
  if ($taskTitle) {
    if ($title -eq $taskTitle) {
      $score += 4
    } elseif ($title -match '(?:\.{3}|\u2026)$') {
      $prefix = ($title -replace '(?:\.{3}|\u2026)$', '').TrimEnd()
      if ($prefix.Length -ge 8 -and $taskTitle.StartsWith($prefix, [StringComparison]::OrdinalIgnoreCase)) {
        $score += 2
      }
    }
  }
  if ($score -gt $bestScore) {
    $selected = $window
    $bestScore = $score
  }
}
if ([AntigravityFocus]::Activate($selected.Handle)) { exit 0 }
exit 3
`;

export async function focusAntigravityWindow(target?: ConversationFocusTarget): Promise<boolean> {
  if (process.platform === 'win32') {
    const input = Buffer.from(JSON.stringify({
      title: target?.title,
      workspaceName: target?.workspace ? path.win32.basename(target.workspace) : undefined
    }), 'utf8').toString('base64');
    const script = "$target = [Text.Encoding]::UTF8.GetString([Convert]::FromBase64String('" +
      input + "')) | ConvertFrom-Json\n" + focusScript;
    const encoded = Buffer.from(script, 'utf16le').toString('base64');
    const powershell = path.join(process.env.SystemRoot || 'C:\\Windows',
      'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
    try {
      await exec(powershell, ['-NoProfile', '-NonInteractive', '-EncodedCommand', encoded], {
        windowsHide: true,
        timeout: 7_000
      });
      return true;
    } catch {
      // Launch via the registered executable so the client restores its existing view.
      // Passing an empty deep link can navigate the client to a blank conversation.
      try {
        const application = await app.getApplicationInfoForProtocol('antigravity://');
        return !(await shell.openPath(application.path));
      } catch {
        return false;
      }
    }
  }
  try {
    await shell.openExternal('antigravity://');
    return true;
  } catch {
    return false;
  }
}
