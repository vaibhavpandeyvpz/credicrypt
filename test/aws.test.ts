import { it, expect, vi } from "vitest";
import { awsSecretsManager } from "../src/aws-secrets-manager.js";
import { awsSsm } from "../src/aws-ssm.js";
import {
  CreateSecretCommand,
  DeleteSecretCommand,
  DescribeSecretCommand,
  GetSecretValueCommand,
  PutSecretValueCommand,
  type SecretsManagerClient,
} from "@aws-sdk/client-secrets-manager";
import {
  DeleteParameterCommand,
  GetParameterCommand,
  PutParameterCommand,
  type SSMClient,
} from "@aws-sdk/client-ssm";

function setup() {
  const send = vi.fn();
  const client = { send } as unknown as SSMClient & SecretsManagerClient;
  return {
    send,
    ssm: awsSsm(client, "kms"),
    sm: awsSecretsManager(client, "kms"),
    command: (n: number) => send.mock.calls[n]![0],
  };
}
const failure = (name: string) => Object.assign(new Error(name), { name });
const missing = failure("ResourceNotFoundException"),
  invalid = failure("InvalidRequestException"),
  denied = failure("AccessDeniedException");

it("writes encrypted parameters, decrypts on read and deletes by name", async () => {
  const { send, ssm, command } = setup();
  await ssm.set("k", "v");
  expect(command(0)).toBeInstanceOf(PutParameterCommand);
  expect(command(0).input).toEqual({
    Name: "k",
    Value: "v",
    Overwrite: true,
    Type: "SecureString",
    KeyId: "kms",
  });
  send.mockResolvedValue({ Parameter: { Type: "SecureString", Value: "v" } });
  expect(await ssm.get("k")).toBe("v");
  expect(command(1)).toBeInstanceOf(GetParameterCommand);
  expect(command(1).input).toEqual({ Name: "k", WithDecryption: true });
  expect(await ssm.remove("k")).toBe(true);
  expect(command(2)).toBeInstanceOf(DeleteParameterCommand);
  expect(command(2).input).toEqual({ Name: "k" });
});
it("rejects malformed and plaintext parameters", async () => {
  const { send, ssm } = setup();
  for (const Parameter of [
    undefined,
    { Type: "String", Value: "v" },
    { Type: "SecureString" },
  ]) {
    send.mockResolvedValue({ Parameter });
    await expect(ssm.get("k")).rejects.toThrow("SecureString");
  }
});
it("handles missing values and propagates other failures", async () => {
  const { send, ssm, sm } = setup();
  for (const [backend, error] of [
    [ssm, failure("ParameterNotFound")],
    [sm, missing],
  ] as const) {
    send.mockRejectedValue(error);
    expect(await backend.get("k")).toBeNull();
    expect(await backend.remove("k")).toBe(false);
    for (const reason of [denied, null]) {
      send.mockRejectedValue(reason);
      await expect(backend.get("k")).rejects.toBe(reason);
      await expect(backend.remove("k")).rejects.toBe(reason);
      await expect(backend.set("k", "v")).rejects.toBe(reason);
    }
  }
});
it("updates, reads and schedules recovery with AWS defaults", async () => {
  const { send, sm, command } = setup();
  send.mockResolvedValue({ SecretString: "v" });
  await sm.set("k", "v");
  expect(command(0)).toBeInstanceOf(PutSecretValueCommand);
  expect(command(0).input).toEqual({ SecretId: "k", SecretString: "v" });
  expect(await sm.get("k")).toBe("v");
  expect(command(1)).toBeInstanceOf(GetSecretValueCommand);
  expect(command(1).input).toEqual({ SecretId: "k" });
  expect(await sm.remove("k")).toBe(true);
  expect(command(2)).toBeInstanceOf(DescribeSecretCommand);
  expect(command(3)).toBeInstanceOf(DeleteSecretCommand);
  expect(command(3).input).toEqual({ SecretId: "k" });
  send.mockResolvedValue({});
  await expect(sm.get("k")).rejects.toThrow("text secret");
});
it("recognizes pending deletion only when confirmed", async () => {
  const { send, sm } = setup();
  send
    .mockRejectedValueOnce(invalid)
    .mockResolvedValue({ DeletedDate: new Date() });
  expect(await sm.get("k")).toBeNull();
  expect(await sm.remove("k")).toBe(false);
  expect(send).toHaveBeenCalledTimes(3);
  send.mockRejectedValueOnce(invalid).mockResolvedValue({});
  await expect(sm.get("k")).rejects.toBe(invalid);
});
it("creates on first write and retries one concurrent creation", async () => {
  const { send, sm, command } = setup();
  send.mockRejectedValueOnce(missing);
  await sm.set("k", "v");
  expect(command(1)).toBeInstanceOf(CreateSecretCommand);
  expect(command(1).input).toEqual({
    Name: "k",
    SecretString: "v",
    KmsKeyId: "kms",
  });
  send
    .mockRejectedValueOnce(missing)
    .mockRejectedValueOnce(failure("ResourceExistsException"));
  await sm.set("k", "v");
  expect(command(4)).toBeInstanceOf(PutSecretValueCommand);
  expect(command(4).input).toEqual(command(0).input);
  for (const error of [denied, null]) {
    send.mockRejectedValueOnce(missing).mockRejectedValueOnce(error);
    await expect(sm.set("k", "v")).rejects.toBe(error);
  }
});
