import { ChildProcess, spawn } from 'node:child_process';
import { PassThrough } from 'node:stream';
import { expect, test, vi } from 'vitest';
import { FullscreenMonitor } from './fullscreen';

vi.mock('node:child_process', async (importOriginal) => ({
  ...await importOriginal<typeof import('node:child_process')>(),
  spawn: vi.fn()
}));

test.skipIf(process.platform !== 'win32')('clears the fullscreen state when its worker exits', () => {
  const stdout = new PassThrough();
  const child = Object.assign(new ChildProcess(), { stdout });
  vi.mocked(spawn).mockReturnValueOnce(child);
  const onChange = vi.fn();
  const monitor = new FullscreenMonitor(onChange);

  monitor.start();
  stdout.write('1\n');
  child.emit('close', 1);
  stdout.write('1\n');

  expect(onChange.mock.calls).toEqual([[true], [false]]);
  expect(monitor.isRunning()).toBe(false);
  stdout.destroy();
});
