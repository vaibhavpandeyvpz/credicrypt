import { providerValidator } from "./names.js";
import type { SecretManagerServiceClient } from "@google-cloud/secret-manager";
import type { CredentialBackend } from "./index.js";

const NOT_FOUND = 5,
  ALREADY_EXISTS = 6;
function hasCode(error: unknown, code: number) {
  return (
    typeof error === "object" &&
    error !== null &&
    "code" in error &&
    error.code === code
  );
}

export function gcpSecretManager(
  client: SecretManagerServiceClient,
  projectId: string,
): CredentialBackend {
  if (!projectId || projectId.includes("/"))
    throw new TypeError("Expected a Google Cloud project ID");
  const parent = "projects/" + projectId;
  const path = (id: string) => parent + "/secrets/" + id;
  return {
    validate: providerValidator(
      "Google Secret Manager",
      /^[a-zA-Z0-9_-]+$/,
      255,
    ),
    async *list(prefix) {
      for await (const secret of client.listSecretsAsync({
        parent,
        ...(prefix ? { filter: "name:" + prefix } : {}),
      })) {
        const id = secret.name?.split("/").pop();
        if (id?.startsWith(prefix)) yield id;
      }
    },

    async get(id) {
      try {
        const [version] = await client.accessSecretVersion({
          name: path(id) + "/versions/latest",
        });
        const data = version.payload?.data;
        if (data == null) throw new Error("Missing secret payload");
        return new TextDecoder("utf-8", {
          fatal: true,
          ignoreBOM: true,
        }).decode(
          typeof data === "string" ? Buffer.from(data, "base64") : data,
        );
      } catch (error) {
        if (hasCode(error, NOT_FOUND)) return null;
        throw error;
      }
    },
    async set(secretId, value) {
      const request = {
        parent: path(secretId),
        payload: { data: Buffer.from(value) },
      };
      try {
        await client.addSecretVersion(request);
      } catch (error) {
        if (!hasCode(error, NOT_FOUND)) throw error;
        try {
          await client.createSecret({
            parent,
            secretId,
            secret: { replication: { automatic: {} } },
          });
        } catch (conflict) {
          if (!hasCode(conflict, ALREADY_EXISTS)) throw conflict;
        }
        await client.addSecretVersion(request);
      }
    },
    async remove(id) {
      try {
        await client.deleteSecret({ name: path(id) });
        return true;
      } catch (error) {
        if (hasCode(error, NOT_FOUND)) return false;
        throw error;
      }
    },
  };
}
