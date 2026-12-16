import { platform } from "node:os";
vi.mock("node:os", () => ({ platform: vi.fn(() => "linux") }));
import { expect, it, vi } from "vitest";
import {
  CredentialStore,
  credentialId,
  legacyCredentialId,
  type CredentialBackend,
} from "../src/index.js";
import { nativeBackend } from "../src/native.js";
import { AsyncEntry, findCredentialsAsync } from "@napi-rs/keyring";

const entry = vi.hoisted(() => ({
  getPassword: vi.fn(),
  setPassword: vi.fn(),
  deleteCredential: vi.fn(),
}));
vi.mock("@napi-rs/keyring", () => ({
  findCredentialsAsync: vi.fn(),
  AsyncEntry: vi.fn(
    class {
      static withTarget: () => typeof entry = vi.fn(() => entry);
      constructor() {
        return entry;
      }
    },
  ),
}));

it("routes exact credentials to an independent custom backend", async () => {
  const data = new Map<string, string>();
  const backend: CredentialBackend = {
    async get(id) {
      return data.get(id) ?? null;
    },
    async set(id, value) {
      data.set(id, value);
    },
    async remove(id) {
      return data.delete(id);
    },
  };
  const a = new CredentialStore(backend),
    b = new CredentialStore(backend, "other");
  await a.set("a/b", "c", " 🔑\n");
  expect(data.get(credentialId("a/b", "c"))).toBe(" 🔑\n");
  expect(await b.get("a/b", "c")).toBeNull();
  expect(await a.get("a", "b/c")).toBeNull();
  expect(await a.get("a/b", "c")).toBe(" 🔑\n");
  expect(await a.remove("a/b", "c")).toBe(true);
  expect(await a.remove("a/b", "c")).toBe(false);
});
it("rejects invalid input without calling storage", async () => {
  const backend = nativeBackend();
  expect(() => new CredentialStore(backend, "")).toThrow("namespace");
  const store = new CredentialStore(backend);
  await expect(store.get("", "a")).rejects.toThrow("service");
  await expect(store.remove("s", null as never)).rejects.toThrow("account");
  for (const value of ["", "secret\0", "\ud800"])
    await expect(store.set("s", "a", value)).rejects.toThrow("password");
  expect(AsyncEntry).not.toHaveBeenCalled();
});
it("uses async native operations and pins Secret Service", async () => {
  const backend = nativeBackend();
  entry.getPassword.mockResolvedValue("value");
  entry.deleteCredential.mockResolvedValue(true);
  await backend.set("key", "value");
  expect(entry.setPassword).toHaveBeenCalledWith("value");
  expect(await backend.get("key")).toBe("value");
  expect(await backend.remove("key")).toBe(true);
  expect(AsyncEntry).toHaveBeenCalledWith("creditcrypt", "key", {
    linux: { store: "secret-service" },
  });
  entry.getPassword.mockRejectedValue(new Error("locked"));
  await expect(backend.get("key")).rejects.toThrow("locked");
});

it("keeps resource names stable across releases", () => {
  expect(legacyCredentialId("service", "account")).toBe(
    "creditcrypt_v1_2ffa3782e7f2a48cc0566d228a0bce5d7c2032258b37e6e2e0453fe2359a268d",
  );
});

it("scopes native enumeration and returns metadata only", async () => {
  const store = new CredentialStore(nativeBackend(), "work");
  vi.mocked(findCredentialsAsync).mockResolvedValue([
    { account: "github--alice", password: "private" },
  ]);
  expect(await store.list()).toEqual([{ service: "github", account: "alice" }]);
  expect(findCredentialsAsync).toHaveBeenCalledWith("creditcrypt--work");
  await store.set("github", "alice", "secret");
  expect(AsyncEntry).toHaveBeenCalledWith(
    "creditcrypt--work",
    "github--alice",
    { linux: { store: "secret-service" } },
  );
});

it("disambiguates Windows targets while preserving visible account names", async () => {
  vi.mocked(platform).mockReturnValue("win32");
  const store = new CredentialStore(nativeBackend(), "Work");
  await store.set("github", "Alice", "sample");
  expect(AsyncEntry.withTarget).toHaveBeenCalledWith(
    "github--%41%lice.creditcrypt--%57%ork",
    "creditcrypt--Work",
    "github--Alice",
  );
  vi.mocked(findCredentialsAsync).mockResolvedValue([]);
  expect(await store.list()).toEqual([]);
  expect(findCredentialsAsync).toHaveBeenCalledWith("creditcrypt--%57%ork");
});
