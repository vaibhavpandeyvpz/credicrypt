import { it, expect, vi } from "vitest";
import {
  CredentialStore,
  credentialId,
  type CredentialBackend,
} from "../src/index.js";
import { awsSsm } from "../src/aws-ssm.js";
import { awsSecretsManager } from "../src/aws-secrets-manager.js";
import { gcpSecretManager } from "../src/gcp-secret-manager.js";
import { nativeBackend } from "../src/native.js";
import { azureKeyVault } from "../src/azure-key-vault.js";
import { ListSecretsCommand } from "@aws-sdk/client-secrets-manager";
import { DescribeParametersCommand } from "@aws-sdk/client-ssm";

const prefix = "creditcrypt--default--",
  key = credentialId("github", "alice");
const first = { service: "github", account: "alice" },
  second = { service: "github", account: "Bob" },
  third = { service: "mail", account: "alice" };
const methods = { get: vi.fn(), set: vi.fn(), remove: vi.fn() };
it("decodes literal names, ignores invalid and duplicate keys, and combines filters", async () => {
  expect(key).toBe(prefix + "github--alice");
  const list = vi.fn(async () => [
    "other",
    "creditcrypt--other--github--alice",
    prefix + "invalid",
    prefix + "--alice",
    prefix + "a--b--c",
    key,
    key,
    credentialId("github", "Bob"),
    credentialId("mail", "alice"),
    credentialId("网站", "é"),
  ]);
  const store = new CredentialStore({ ...methods, list });
  expect(await store.list()).toEqual([
    first,
    second,
    third,
    { service: "网站", account: "é" },
  ]);
  expect(list).toHaveBeenCalledWith(prefix);
  expect(await store.list({ service: "github" })).toEqual([first, second]);
  expect(await store.list({ account: "alice" })).toEqual([first, third]);
  expect(
    await store.list({ service: "github", account: "alice", search: "ICE" }),
  ).toEqual([first]);
  expect(await store.list({ search: "GiT" })).toEqual([first, second]);
  expect(await store.list({ search: "É" })).toEqual([
    { service: "网站", account: "é" },
  ]);
  expect(await store.list({ search: "bob", limit: 1 })).toEqual([second]);
  expect(await store.list({ service: "GitHub" })).toEqual([]);
  expect(methods.get).not.toHaveBeenCalled();
});
it("validates filters and handles unsupported backends", async () => {
  await expect(new CredentialStore(methods).list()).rejects.toThrow(
    "does not support",
  );
  const list = vi.fn(async () => [key]);
  const store = new CredentialStore({ ...methods, list });
  for (const limit of [-1, NaN, 1.1, Infinity])
    await expect(store.list({ limit })).rejects.toThrow("limit");
  expect(await store.list({ limit: 0 })).toEqual([]);
  for (const value of ["a--b", "a-", "-a"])
    await expect(store.list({ account: value })).rejects.toThrow("account");
  expect(list).not.toHaveBeenCalled();
  const backend: CredentialBackend = {
    ...methods,
    list,
    validate(value) {
      if (value === "alice") throw new Error("failed");
    },
  };
  await expect(new CredentialStore(backend).list()).rejects.toThrow("failed");
});
it("validates provider names and composite lengths before I/O", async () => {
  const send = vi.fn();
  for (const [backend, invalid, max] of [
    [awsSecretsManager({ send } as never), "?", 512],
    [awsSsm({ send } as never), "/", 1011],
    [gcpSecretManager({} as never, "demo"), "@", 255],
    [nativeBackend(), "*", 513],
    [azureKeyVault({} as never), "A", 127],
  ] as const) {
    expect(() => new CredentialStore(backend, invalid)).toThrow("namespace");
    const store = new CredentialStore(backend);
    await expect(store.get("s", invalid)).rejects.toThrow("account");
    await expect(store.set(invalid, "a", "v")).rejects.toThrow("service");
    await expect(store.remove("s", "a".repeat(max))).rejects.toThrow("key");
    expect(() => backend.validate!(key, "key")).not.toThrow();
  }
  expect(send).not.toHaveBeenCalled();
});
it("pages through Secrets Manager and stops at the requested limit", async () => {
  const send = vi
    .fn()
    .mockResolvedValueOnce({ NextToken: "more" })
    .mockResolvedValueOnce({
      SecretList: [{}, { Name: key, DeletedDate: new Date() }, { Name: key }],
      NextToken: "unused",
    });
  const store = new CredentialStore(awsSecretsManager({ send } as never));
  expect(await store.list({ limit: 1 })).toEqual([first]);
  expect(send).toHaveBeenCalledTimes(2);
  expect(send.mock.calls[0]![0]).toBeInstanceOf(ListSecretsCommand);
  expect(send.mock.calls[1]![0].input).toEqual({
    Filters: [{ Key: "name", Values: [prefix] }],
    NextToken: "more",
  });
  send.mockResolvedValue({});
  expect(await store.list()).toEqual([]);
});
it("only lists SecureString parameters across pages", async () => {
  const send = vi
    .fn()
    .mockResolvedValueOnce({ NextToken: "next" })
    .mockResolvedValueOnce({
      Parameters: [
        {},
        { Name: credentialId("s", "a"), Type: "String" },
        { Name: key, Type: "SecureString" },
      ],
    });
  const store = new CredentialStore(awsSsm({ send } as never));
  expect(await store.list()).toEqual([first]);
  expect(send.mock.calls[0]![0]).toBeInstanceOf(DescribeParametersCommand);
  expect(send.mock.calls[1]![0].input).toEqual({
    ParameterFilters: [{ Key: "Name", Option: "BeginsWith", Values: [prefix] }],
    NextToken: "next",
  });
});
it("streams Google resource names without reading payloads", async () => {
  const listSecretsAsync = vi.fn(async function* () {
    yield {};
    yield { name: "projects/123/secrets/other" + key };
    yield { name: "projects/123/secrets/" + key };
  });
  const store = new CredentialStore(
    gcpSecretManager({ listSecretsAsync } as never, "demo"),
  );
  expect(await store.list()).toEqual([first]);
  expect(listSecretsAsync).toHaveBeenCalledWith({
    parent: "projects/demo",
    filter: "name:" + prefix,
  });
});
