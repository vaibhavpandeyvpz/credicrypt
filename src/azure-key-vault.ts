import type { SecretClient } from "@azure/keyvault-secrets";
import type { CredentialBackend } from "./index.js";
import { providerValidator } from "./names.js";

function isMissing(error: unknown) {
  return (
    error instanceof Error && "code" in error && error.code === "SecretNotFound"
  );
}

export function azureKeyVault(client: SecretClient): CredentialBackend {
  return {
    // Vault identifiers are case insensitive. Keep a single canonical spelling.
    validate: providerValidator("Azure Key Vault", /^[a-z0-9-]+$/, 127),
    async *list(prefix) {
      for await (const { name } of client.listPropertiesOfSecrets()) {
        if (name.startsWith(prefix)) yield name;
      }
    },
    async get(key) {
      try {
        const { value } = await client.getSecret(key);
        if (value === undefined)
          throw new Error("Missing Key Vault secret value");
        return value;
      } catch (error) {
        if (isMissing(error)) return null;
        throw error;
      }
    },
    async set(key, value) {
      await client.setSecret(key, value);
    },
    async remove(key) {
      try {
        const poller = await client.beginDeleteSecret(key);
        await poller.pollUntilDone();
        return true;
      } catch (error) {
        if (isMissing(error)) return false;
        throw error;
      }
    },
  };
}
