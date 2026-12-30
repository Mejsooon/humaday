import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

import { afterEach, describe, expect, it, vi } from "vitest";

import { claudeEnv, findClaude, questionArgs } from "./claude";

const bridge = { url: "http://127.0.0.1:5/mcp", authorization: "Bearer secret", stop() {} };

describe("claudeEnv", () => {
  it("keeps every way to sign in and takes away only the marks of another Claude Code", () => {
    const env = { ANTHROPIC_API_KEY: "a", CLAUDE_CODE_OAUTH_TOKEN: "b", CLAUDE_CODE_USE_BEDROCK: "1", CLAUDE_CODE_DISABLE_FILE_MENTIONS: "0", Path: "p", CLAUDECODE: "1", CLAUDE_CODE_ENTRYPOINT: "cli" };
    expect(claudeEnv(env)).toEqual({ ANTHROPIC_API_KEY: "a", CLAUDE_CODE_OAUTH_TOKEN: "b", CLAUDE_CODE_USE_BEDROCK: "1", Path: "p", MCP_CONNECTION_NONBLOCKING: "0", ENABLE_CLAUDEAI_MCP_SERVERS: "false", CLAUDE_CODE_DISABLE_FILE_MENTIONS: "1", ENABLE_MCP_LARGE_OUTPUT_FILES: "0" });
  });

  it("carries the token of the bridge, which never goes through a proxy", () => {
    expect(claudeEnv({ NO_PROXY: "example.com" }, bridge)).toMatchObject({ HUMADAY_BRIDGE: "Bearer secret", NO_PROXY: "example.com,127.0.0.1" });
    expect(questionArgs(bridge).join(" ")).toContain(bridge.url);
    expect(questionArgs(bridge).join(" ")).not.toContain("secret");
  });
});

describe("findClaude", () => {
  const home = mkdtempSync(path.join(tmpdir(), "humaday-find-"));
  afterEach(() => {
    vi.unstubAllEnvs();
    rmSync(home, { recursive: true, force: true });
  });

  it("looks only in the known places", () => {
    for (const name of ["USERPROFILE", "HOME", "LOCALAPPDATA", "APPDATA"]) vi.stubEnv(name, home);
    vi.stubEnv("PATH", home);
    mkdirSync(home, { recursive: true });
    writeFileSync(path.join(home, "claude.exe"), "");
    expect(findClaude()).toBeNull();
    const file = path.join(home, "npm/node_modules/@anthropic-ai/claude-code/bin/claude.exe");
    mkdirSync(path.dirname(file), { recursive: true });
    writeFileSync(file, "");
    expect(findClaude()).toEqual([file]);
    vi.stubEnv("APPDATA", ".");
    expect(findClaude()).toBeNull();
    expect(findClaude("[]")).toBeNull();
  });
});
