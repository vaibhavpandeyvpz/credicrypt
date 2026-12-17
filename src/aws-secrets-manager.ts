import { providerValidator } from "./names.js";
import {
  ListSecretsCommand,
  CreateSecretCommand,
  DeleteSecretCommand,
  DescribeSecretCommand,
  GetSecretValueCommand,
  PutSecretValueCommand,
  type SecretsManagerClient,
} from "@aws-sdk/client-secrets-manager";
import type { CredentialBackend } from "./index.js";

export function awsSecretsManager(
  client: SecretsManagerClient,
  kmsKeyId?: string,
): CredentialBackend {
  // A scheduled deletion blocks reads and reserves the name until recovery expires.
  async function assertAbsent(SecretId: string, error: unknown) {
    if (error instanceof Error && error.name === "ResourceNotFoundException")
      return;
    if (error instanceof Error && error.name === "InvalidRequestException") {
      const result = await client.send(new DescribeSecretCommand({ SecretId }));
      if (result.DeletedDate) return;
    }
    throw error;
  }
  return {
    separator: "/",
    validate: providerValidator(
      "AWS Secrets Manager",
      /^[a-zA-Z0-9_+=.@/-]+$/,
      512,
    ),
    async *list(prefix) {
      let NextToken: string | undefined;
      do {
        const page = await client.send(
          new ListSecretsCommand({
            Filters: prefix ? [{ Key: "name", Values: [prefix] }] : undefined,
            NextToken,
          }),
        );
        for (const secret of page.SecretList ?? [])
          if (secret.Name && !secret.DeletedDate) yield secret.Name;
        NextToken = page.NextToken;
      } while (NextToken);
    },

    async get(SecretId) {
      try {
        const { SecretString } = await client.send(
          new GetSecretValueCommand({ SecretId }),
        );
        if (SecretString === undefined)
          throw new Error("Expected a text secret");
        return SecretString;
      } catch (error) {
        await assertAbsent(SecretId, error);
        return null;
      }
    },
    async set(SecretId, SecretString) {
      try {
        await client.send(
          new PutSecretValueCommand({ SecretId, SecretString }),
        );
      } catch (error) {
        if (!(
          error instanceof Error && error.name === "ResourceNotFoundException"
        ))
          throw error;
        try {
          await client.send(
            new CreateSecretCommand({
              Name: SecretId,
              SecretString,
              KmsKeyId: kmsKeyId,
            }),
          );
        } catch (conflict) {
          if (!(
            conflict instanceof Error &&
            conflict.name === "ResourceExistsException"
          ))
            throw conflict;
          await client.send(
            new PutSecretValueCommand({ SecretId, SecretString }),
          );
        }
      }
    },
    async remove(SecretId) {
      try {
        const info = await client.send(new DescribeSecretCommand({ SecretId }));
        if (info.DeletedDate) return false;
        await client.send(new DeleteSecretCommand({ SecretId }));
        return true;
      } catch (error) {
        await assertAbsent(SecretId, error);
        return false;
      }
    },
  };
}
