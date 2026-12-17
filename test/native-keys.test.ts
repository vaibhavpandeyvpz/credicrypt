import { it, expect, vi } from "vitest";
import { platform } from "node:os";
import { CredentialStore } from "../src/index.js";
import { nativeBackend } from "../src/native.js";
vi.mock("node:os", () => ({ platform: vi.fn() }));
const run = vi.hoisted(() => vi.fn());
vi.mock("node:child_process", () => ({
  execFile: (command: string, args: string[], _: unknown, callback: Function) =>
    callback(null, { stdout: run(command, args) }),
}));
it("reads Windows generic targets and reverses case escaping", async () => {
  vi.mocked(platform).mockReturnValue("win32");
  vi.stubEnv("SystemRoot", "C:/Windows");
  try {
    run.mockReturnValue(
      "Target: LegacyGeneric:target=work:git:%41%lice\r\nTarget: LegacyGeneric:target=home:git:me\r\nTarget: LegacyGeneric:target=work:git:%zz%",
    );
    expect(await new CredentialStore(nativeBackend(), "work").list()).toEqual([
      { service: "git", account: "Alice" },
    ]);
    expect(run).toHaveBeenCalledWith(expect.stringContaining("cmdkey.exe"), [
      "/list",
    ]);
  } finally {
    vi.unstubAllEnvs();
  }
});
it("reads only generic macOS metadata, including hex-encoded strings", async () => {
  vi.mocked(platform).mockReturnValue("darwin");
  run.mockReturnValue(`keychain: "login"
class: "genp"
    "acct"<blob>=0xC3A9  "..."
    "svce"<blob>="work:git"
keychain: "login"
class: "genp"
    "svce"<blob>="missing"
keychain: "login"
class: "genp"
    "acct"<blob>="a:b"
    "svce"<blob>="work"
keychain: "login"
class: "genp"
    "acct"<blob>="missing"
keychain: "login"
class: "inet"
    "acct"<blob>="alice"
    "svce"<blob>="work:mail"`);
  expect(await new CredentialStore(nativeBackend(), "work").list()).toEqual([
    { service: "git", account: "é" },
  ]);
  expect(run).toHaveBeenCalledWith("/usr/bin/security", ["dump-keychain"]);
});
it("reads Secret Service item attributes across unlocked and locked items", async () => {
  vi.mocked(platform).mockReturnValue("linux");
  for (const data of [
    [
      ["/first", "/second"],
      ["/third", "/fourth"],
    ],
    { username: "missing" },
    { service: "missing" },
    { service: "wrong", username: "user:name" },
    { service: "git", username: "alice" },
  ])
    run.mockReturnValueOnce(JSON.stringify({ data }));
  expect(await new CredentialStore(nativeBackend()).list()).toEqual([
    { service: "git", account: "alice" },
  ]);
  expect(run).toHaveBeenLastCalledWith(
    "/usr/bin/busctl",
    expect.arrayContaining(["/fourth", "Attributes"]),
  );
});
