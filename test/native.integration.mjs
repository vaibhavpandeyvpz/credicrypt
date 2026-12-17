import { randomUUID } from "node:crypto";
import assert from "node:assert/strict";
import { CredentialStore } from "creditcrypt";
import { nativeBackend } from "creditcrypt/native";

const store = new CredentialStore(nativeBackend(), randomUUID());
const key = ["integration", "temporary"];
assert.equal(await store.get(...key), null);
try {
  await store.set(...key, "sample 🔑");
  assert.equal(await store.get(...key), "sample 🔑");
  assert.deepEqual(await store.list({ search: "TEMP" }), [
    { service: key[0], account: key[1] },
  ]);
  await store.set(...key, "updated");
  assert.equal(await store.get(...key), "updated");
} finally {
  assert.equal(await store.remove(...key), true);
}
assert.equal(await store.remove(...key), false);
assert.equal(await store.get(...key), null);

assert.deepEqual(await store.list(), []);
if (process.platform === "win32") {
  const windowsStore = new CredentialStore(
    nativeBackend(),
    "Work-" + randomUUID(),
  );
  try {
    await windowsStore.set("git", "alice", "one");
    await windowsStore.set("git", "Alice", "two");
    assert.equal(await windowsStore.get("git", "alice"), "one");
    assert.equal(await windowsStore.get("git", "Alice"), "two");
    assert.deepEqual((await windowsStore.list()).map((c) => c.account).sort(), [
      "Alice",
      "alice",
    ]);
  } finally {
    await windowsStore.remove("git", "alice");
    await windowsStore.remove("git", "Alice");
  }
}

const service = randomUUID();
const direct = new CredentialStore(nativeBackend());
const scoped = new CredentialStore(nativeBackend(), randomUUID());
try {
  await direct.set(service, "temporary", "without namespace");
  await scoped.set(service, "temporary", "with namespace");
  assert.equal(await direct.get(service, "temporary"), "without namespace");
  assert.equal(await scoped.get(service, "temporary"), "with namespace");
  assert.deepEqual(await direct.list({ service }), [
    { service, account: "temporary" },
  ]);
  assert.deepEqual(await scoped.list(), [{ service, account: "temporary" }]);
} finally {
  await Promise.all([
    direct.remove(service, "temporary"),
    scoped.remove(service, "temporary"),
  ]);
}
