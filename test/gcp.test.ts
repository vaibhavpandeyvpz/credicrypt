import { expect, it, vi } from "vitest";
import type { SecretManagerServiceClient } from "@google-cloud/secret-manager";
import { gcpSecretManager } from "../src/gcp-secret-manager.js";

function setup(project = "demo") {
  const client = {
    accessSecretVersion: vi.fn(),
    addSecretVersion: vi.fn(),
    createSecret: vi.fn(),
    deleteSecret: vi.fn(),
  };
  return {
    client,
    backend: gcpSecretManager(
      client as unknown as SecretManagerServiceClient,
      project,
    ),
  };
}
const path = "projects/demo/secrets/key";
it("requires a project ID", () => {
  expect(() => setup("a/b")).toThrow("project ID");
  expect(() => gcpSecretManager({} as SecretManagerServiceClient, "")).toThrow(
    "project ID",
  );
});
it("reads the latest binary or base64 payload and rejects invalid data", async () => {
  const { client, backend } = setup();
  const text = "\ufeff🔑";
  for (const data of [
    Buffer.from(text),
    Buffer.from(text).toString("base64"),
  ]) {
    client.accessSecretVersion.mockResolvedValue([{ payload: { data } }]);
    expect(await backend.get("key")).toBe(text);
  }
  expect(client.accessSecretVersion).toHaveBeenCalledWith({
    name: path + "/versions/latest",
  });
  client.accessSecretVersion.mockResolvedValue([{}]);
  await expect(backend.get("key")).rejects.toThrow("payload");
  client.accessSecretVersion.mockResolvedValue([
    { payload: { data: Buffer.from([255]) } },
  ]);
  await expect(backend.get("key")).rejects.toThrow();
});
it("adds versions and deletes the whole secret", async () => {
  const { client, backend } = setup();
  await backend.set("key", "value");
  expect(client.addSecretVersion).toHaveBeenCalledWith({
    parent: path,
    payload: { data: Buffer.from("value") },
  });
  expect(client.createSecret).not.toHaveBeenCalled();
  expect(await backend.remove("key")).toBe(true);
  expect(client.deleteSecret).toHaveBeenCalledWith({ name: path });
});
it("creates missing secrets and handles creation races", async () => {
  const { client, backend } = setup();
  client.addSecretVersion.mockRejectedValueOnce({ code: 5 });
  await backend.set("key", "value");
  expect(client.createSecret).toHaveBeenCalledWith({
    parent: "projects/demo",
    secretId: "key",
    secret: { replication: { automatic: {} } },
  });
  expect(client.addSecretVersion).toHaveBeenCalledTimes(2);
  client.addSecretVersion.mockRejectedValueOnce({ code: 5 });
  client.createSecret.mockRejectedValueOnce({ code: 6 });
  await backend.set("key", "value");
  expect(client.addSecretVersion).toHaveBeenCalledTimes(4);
  client.addSecretVersion.mockRejectedValueOnce({ code: 5 });
  client.createSecret.mockRejectedValueOnce({ code: 7 });
  await expect(backend.set("key", "value")).rejects.toEqual({ code: 7 });
});
it("only treats NOT_FOUND as absence", async () => {
  const { client, backend } = setup();
  client.accessSecretVersion.mockRejectedValue({ code: 5 });
  client.deleteSecret.mockRejectedValue({ code: 5 });
  expect(await backend.get("key")).toBeNull();
  expect(await backend.remove("key")).toBe(false);
  for (const error of [null, "failure", new Error(), { code: 7 }]) {
    client.accessSecretVersion.mockRejectedValue(error);
    client.addSecretVersion.mockRejectedValue(error);
    client.deleteSecret.mockRejectedValue(error);
    await expect(backend.get("key")).rejects.toBe(error);
    await expect(backend.set("key", "value")).rejects.toBe(error);
    await expect(backend.remove("key")).rejects.toBe(error);
  }
});
