import { platform } from "node:os";
vi.mock("node:os", () => ({ platform: vi.fn(() => "linux") }));
import { expect, it, vi } from "vitest";
import {
  CredentialStore,
  credentialId,
  type CredentialBackend,
} from "../src/index.js";
import { nativeBackend } from "../src/native.js";
import { AsyncEntry } from "@napi-rs/keyring";

const entry = vi.hoisted(() => ({
  getPassword: vi.fn(),
  setPassword: vi.fn(),
  deleteCredential: vi.fn(),
}));
vi.mock("@napi-rs/keyring", () => ({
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
  await backend.set("service:key", "value");
  expect(entry.setPassword).toHaveBeenCalledWith("value");
  expect(await backend.get("service:key")).toBe("value");
  expect(await backend.remove("service:key")).toBe(true);
  expect(AsyncEntry).toHaveBeenCalledWith("service", "key", {
    linux: { store: "secret-service" },
  });
  entry.getPassword.mockRejectedValue(new Error("locked"));
  await expect(backend.get("service:key")).rejects.toThrow("locked");
});

it("rejects incomplete native keys before opening the vault", async () => {
  const store = nativeBackend();
  for (const key of ["key", ":account", "service:"])
    expect(() => store.get(key)).toThrow("service:account");
});

it("maps native entries to a service and account", async () => {
  const backend = nativeBackend();
  await new CredentialStore(backend, "work").set("github", "alice", "secret");
  expect(AsyncEntry).toHaveBeenCalledWith("work:github", "alice", {
    linux: { store: "secret-service" },
  });
  await new CredentialStore(backend).set("github", "alice", "secret");
  expect(AsyncEntry).toHaveBeenCalledWith("github", "alice", {
    linux: { store: "secret-service" },
  });
});
it("disambiguates Windows targets while preserving visible account names", async () => {
  vi.mocked(platform).mockReturnValue("win32");
  const backend = nativeBackend();
  await new CredentialStore(backend, "hooman").set(
    "crypt",
    "encryption_key",
    "sample",
  );
  expect(AsyncEntry.withTarget).toHaveBeenCalledWith(
    "hooman:crypt:encryption_key",
    "hooman:crypt",
    "encryption_key",
  );
  await new CredentialStore(backend).set("github", "Alice", "sample");
  expect(AsyncEntry.withTarget).toHaveBeenCalledWith(
    "github:%41%lice",
    "github",
    "Alice",
  );
});
