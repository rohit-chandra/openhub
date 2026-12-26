import { spawnSync } from 'node:child_process';
import { rmSync } from 'node:fs';

/**
 * Removes a test's temporary folder. Windows refuses while any process has it as its folder, and
 * that is no reason to fail tests that passed; but it says which processes still run, because one
 * that OpenHub left behind would be a fault.
 */
export function removeFolder(dir: string): void {
  try {
    rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
  } catch (err) {
    const list = process.platform === 'win32' ? spawnSync('powershell', ['-NoProfile', '-Command', `Get-CimInstance Win32_Process | Where-Object { $_.Name -match 'node|cmd|git|bash|opencode|codex|claude' } | ForEach-Object { "$($_.ProcessId) < $($_.ParentProcessId) $($_.CommandLine)" }`], { encoding: 'utf8', timeout: 20_000 }).stdout : '';
    console.warn(`Left behind: ${dir} (${err instanceof Error ? err.message : String(err)}). This process is ${process.pid}. Still running:\n${(list ?? '').split(/\r?\n/).map((l) => l.slice(0, 220)).join('\n')}`);
  }
}
