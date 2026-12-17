import { it, expect, vi } from "vitest";
import { azureKeyVault } from "../src/azure-key-vault.js";
import { CredentialStore } from "../src/index.js";
const key = "github--alice";
function setup() {
  const client = {
    getSecret: vi.fn(),
    setSecret: vi.fn(),
    beginDeleteSecret: vi.fn(),
    listPropertiesOfSecrets: vi.fn(),
  };
  return { client, store: new CredentialStore(azureKeyVault(client as never)) };
}
it("uses Key Vault metadata and waits for deletion", async () => {
  const { client, store } = setup();
  client.listPropertiesOfSecrets.mockReturnValue([
    { name: "elsewhere" },
    { name: key },
  ]);
  expect(await store.list()).toEqual([{ service: "github", account: "alice" }]);
  expect(client.getSecret).not.toHaveBeenCalled();
  await store.set("github", "alice", "value");
  expect(client.setSecret).toHaveBeenCalledWith(key, "value");
  client.getSecret.mockResolvedValue({ value: "value" });
  expect(await store.get("github", "alice")).toBe("value");
  expect(client.getSecret).toHaveBeenCalledWith(key);
  const pollUntilDone = vi.fn();
  client.beginDeleteSecret.mockResolvedValue({ pollUntilDone });
  expect(await store.remove("github", "alice")).toBe(true);
  expect(client.beginDeleteSecret).toHaveBeenCalledWith(key);
  expect(pollUntilDone).toHaveBeenCalledOnce();
});
it("only maps SecretNotFound to absence", async () => {
  const { client, store } = setup();
  const missing = Object.assign(new Error(), { code: "SecretNotFound" });
  client.getSecret.mockRejectedValue(missing);
  client.beginDeleteSecret.mockRejectedValue(missing);
  expect(await store.get("github", "alice")).toBeNull();
  expect(await store.remove("github", "alice")).toBe(false);
  client.getSecret.mockResolvedValue({});
  await expect(store.get("github", "alice")).rejects.toThrow("Missing");
  for (const error of [
    "failed",
    Object.assign(new Error(), { code: "Forbidden" }),
  ]) {
    client.getSecret.mockRejectedValue(error);
    client.beginDeleteSecret.mockRejectedValue(error);
    await expect(store.get("github", "alice")).rejects.toBe(error);
    await expect(store.remove("github", "alice")).rejects.toBe(error);
  }
});

it("filters Azure names by namespace and never normalizes underscores", async () => {
  const { client } = setup();
  const store = new CredentialStore(azureKeyVault(client as never), "hooman");
  client.listPropertiesOfSecrets.mockReturnValue([
    { name: key },
    { name: "hooman--crypt--encryption-key" },
    { name: "other--crypt--key" },
  ]);
  expect(await store.list()).toEqual([
    { service: "crypt", account: "encryption-key" },
  ]);
  await expect(store.set("crypt", "encryption_key", "value")).rejects.toThrow(
    "account",
  );
  expect(client.setSecret).not.toHaveBeenCalled();
});
