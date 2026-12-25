import { describe, expect, it } from 'vitest';
import { hookArgs, tomlArg } from '../../src/engines/cli/codex';

describe('the hooks Codex gets on its command line', () => {
  it('hold nothing that cmd on Windows takes for itself', () => {
    const key = 'C:\\<session-flags>\\config.toml:pre_tool_use:0:0';
    const path = '"C:\\Users\\R&D 100%\\it^s|here!\\hook.cmd"';
    for (const arg of [tomlArg(key), ...hookArgs(path)]) expect(arg).not.toMatch(/[<>&|^%!]/);
    // A TOML basic string and a JSON string read `\uXXXX` the same way.
    expect(JSON.parse(tomlArg(key))).toBe(key);
    expect(JSON.parse(tomlArg(path))).toBe(path);
  });
});
