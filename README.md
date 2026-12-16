# creditcrypt

[![CI](https://github.com/vaibhavpandeyvpz/credicrypt/actions/workflows/ci.yml/badge.svg)](https://github.com/vaibhavpandeyvpz/credicrypt/actions/workflows/ci.yml)
[![npm version](https://img.shields.io/npm/v/creditcrypt.svg?color=cb3837&logo=npm)](https://www.npmjs.com/package/creditcrypt)
[![Node.js 22.13+](https://img.shields.io/badge/Node.js-%E2%89%A522.13-43853d?logo=nodedotjs&logoColor=white)](https://nodejs.org/)
[![TypeScript declarations](https://img.shields.io/badge/TypeScript-types_included-3178c6?logo=typescript&logoColor=white)](#api)
[![Coverage threshold](https://img.shields.io/badge/coverage_threshold-100%25-168354)](https://github.com/vaibhavpandeyvpz/credicrypt/blob/main/vitest.config.ts)
[![MIT license](https://img.shields.io/badge/license-MIT-6366f1)](https://github.com/vaibhavpandeyvpz/credicrypt/blob/main/LICENSE)

Store passwords and API tokens in the operating system's credential vault or a cloud secret manager. Use the same four async methods across Windows, macOS, Linux, AWS, Google Cloud, and Azure.

**Node.js 22.13+ · ESM · TypeScript declarations · Zero runtime dependencies in the core**

[Quick start](#quick-start) · [Backends](#backends) · [API](#api) · [Search](#find-credentials) · [Naming rules](#names-and-validation) · [Cloud setup](#cloud-backends) · [Custom backend](#custom-backend) · [Development](#development)

## Quick start

Install the native adapter's peer dependency alongside the package.

```sh
npm install creditcrypt @napi-rs/keyring
```

Save this as `example.mjs` and run `node example.mjs`. The example uses a temporary namespace and removes its sample credential on exit.

```js
import { randomUUID } from "node:crypto";
import { CredentialStore } from "creditcrypt";
import { nativeBackend } from "creditcrypt/native";

const store = new CredentialStore(nativeBackend(), randomUUID());

try {
  await store.set("github", "alice", "example-token");
  const token = await store.get("github", "alice");
  console.log("Token saved", token !== null);
  console.log(await store.list({ service: "github" }));
  // [{ service: "github", account: "alice" }]
} finally {
  await store.remove("github", "alice");
}
```

In an application, use a stable namespace such as `"my-cli"` so future sessions can find the same credentials.

## Backends

Choose one backend per store. Install only the optional peer dependencies for the backends you use.

| Storage                                                                     | Import from                       | Peer dependency                   |
| --------------------------------------------------------------------------- | --------------------------------- | --------------------------------- |
| Windows Credential Manager, macOS Keychain, Linux Secret Service            | `creditcrypt/native`              | `@napi-rs/keyring`                |
| [AWS Secrets Manager](#aws-secrets-manager)                                 | `creditcrypt/aws-secrets-manager` | `@aws-sdk/client-secrets-manager` |
| [AWS Systems Manager Parameter Store](#aws-systems-manager-parameter-store) | `creditcrypt/aws-ssm`             | `@aws-sdk/client-ssm`             |
| [Google Cloud Secret Manager](#google-cloud-secret-manager)                 | `creditcrypt/gcp-secret-manager`  | `@google-cloud/secret-manager`    |
| [Azure Key Vault](#azure-key-vault)                                         | `creditcrypt/azure-key-vault`     | `@azure/keyvault-secrets`         |
| [Your own storage](#custom-backend)                                         | `creditcrypt`                     | None                              |

Linux requires a D-Bus session and a Secret Service provider such as GNOME Keyring. A locked or unavailable vault can reject operations. The native adapter never falls back to a local file or another provider.

## API

`new CredentialStore(backend, namespace?)` identifies each secret by namespace, service, and account. The value is a single nonempty string. The namespace defaults to `"default"`.

| Call                              | Promise result                                            |
| --------------------------------- | --------------------------------------------------------- |
| `get(service, account)`           | Password string or `null` when absent                     |
| `set(service, account, password)` | `void` after creating or replacing a credential           |
| `remove(service, account)`        | `true` on accepted deletion, `false` when already absent  |
| `list(options?)`                  | Array of `{ service, account }` records in provider order |

Missing credentials resolve to `null` on read and `false` on removal. Invalid input rejects with a `TypeError` or `RangeError`. An invalid namespace throws during construction. Handle provider errors separately from missing credentials.

## Find credentials

```ts
await store.list();
await store.list({ service: "github" });
await store.list({ account: "alice" });
await store.list({ search: "git", limit: 10 });
await store.list({ service: "github", search: "ali" });
```

The service and account filters match exactly. Search matches a case-insensitive substring in either field. All supplied filters must match. The optional limit is a nonnegative safe integer applied after filtering and deduplication. Zero skips the provider call. Cloud adapters follow pagination and stop when the limit is reached.

Only the selected namespace is returned. Cloud adapters read metadata, so a listed secret may have no readable version. The native binding loads credentials for that namespace, including passwords, internally. The library returns only service and account names. Listing can require additional permissions or a vault unlock.

## Names and validation

`credentialId("github", "alice", "my-cli")` returns `creditcrypt--my-cli--github--alice`. Names are visible to anyone with metadata access. Keep sensitive values in the password. Native entries use the service `creditcrypt--my-cli` and account `github--alice`. Windows uses a separate case-safe lookup target.

All inputs must be nonempty well-formed Unicode strings without NUL. The namespace, service and account cannot contain `--` or start or end with a hyphen. The store validates these fields and the full ID before passing a key to a provider. The following limits include the prefix and separators.

| Backend               | Allowed name characters                   |                Maximum ID length |
| --------------------- | ----------------------------------------- | -------------------------------: |
| Native                | Unicode except control characters and `*` | 513 UTF-16 units (library limit) |
| AWS Secrets Manager   | ASCII letters, digits and `_+=.@/-`       |                              512 |
| AWS SSM               | ASCII letters, digits and `_.-`           |                             1011 |
| Google Secret Manager | ASCII letters, digits and `_-`            |                              255 |
| Azure Key Vault       | Lowercase ASCII letters, digits and `-`   |                              127 |

Azure uses case-insensitive identifiers. The adapter requires lowercase names to avoid aliases. Provider-specific payload and environment limits still apply. Provider errors reject the promise. Avoid logging passwords and raw SDK requests.

### Migrating hashed names

Earlier `creditcrypt_v1_` keys cannot be enumerated or resolved automatically. For each known pair, use the original backend and namespace to read the old value, then save it under a valid new name. Check for existing values first. The example leaves the original intact.

```ts
import { CredentialStore, legacyCredentialId } from "creditcrypt";
import { nativeBackend } from "creditcrypt/native";

const backend = nativeBackend();
const store = new CredentialStore(backend, "my-cli");
const oldKey = legacyCredentialId("github", "alice", "my-cli");
const value = await backend.get(oldKey);
if (value !== null && (await store.get("github", "alice")) === null) {
  await store.set("github", "alice", value);
}
```

## Cloud backends

Install `creditcrypt` and the SDK for your chosen provider. Pass in a configured SDK client to control authentication, region, retries, and endpoints. The caller owns the client and its lifecycle.

### AWS Secrets Manager

```sh
npm install creditcrypt @aws-sdk/client-secrets-manager
```

```ts
import { SecretsManagerClient } from "@aws-sdk/client-secrets-manager";
import { CredentialStore } from "creditcrypt";
import { awsSecretsManager } from "creditcrypt/aws-secrets-manager";

const client = new SecretsManagerClient({ region: "us-east-1" });
const store = new CredentialStore(awsSecretsManager(client), "my-cli");
```

Uses ListSecrets, GetSecretValue, PutSecretValue, CreateSecret, DescribeSecret, and DeleteSecret. An optional second argument to `awsSecretsManager` supplies a KMS key ID for creation. Updates append versions. Deletion uses the AWS default recovery window. Pending deletion counts as absent, and AWS reserves the name until restoration or permanent deletion.

### AWS Systems Manager Parameter Store

```sh
npm install creditcrypt @aws-sdk/client-ssm
```

```ts
import { SSMClient } from "@aws-sdk/client-ssm";
import { CredentialStore } from "creditcrypt";
import { awsSsm } from "creditcrypt/aws-ssm";

const client = new SSMClient({ region: "us-east-1" });
const store = new CredentialStore(awsSsm(client), "my-cli");
```

Uses DescribeParameters, GetParameter with decryption, PutParameter with overwrite, and DeleteParameter. Only SecureString values are accepted. Pass a KMS key ID as the optional second argument to `awsSsm`. Grant the required KMS permissions when using customer-managed keys.

### Google Cloud Secret Manager

```sh
npm install creditcrypt @google-cloud/secret-manager
```

```ts
import { SecretManagerServiceClient } from "@google-cloud/secret-manager";
import { CredentialStore } from "creditcrypt";
import { gcpSecretManager } from "creditcrypt/gcp-secret-manager";

const client = new SecretManagerServiceClient();
const store = new CredentialStore(
  gcpSecretManager(client, "my-project"),
  "my-cli",
);
```

Uses ListSecrets, AccessSecretVersion with the latest alias, AddSecretVersion, CreateSecret with automatic replication, and DeleteSecret. Deletion removes the entire secret including all versions. Creation and first version upload are separate operations. A failed upload may leave an empty resource. Retry the write to populate it.

### Azure Key Vault

```sh
npm install creditcrypt @azure/keyvault-secrets @azure/identity
```

```ts
import { DefaultAzureCredential } from "@azure/identity";
import { SecretClient } from "@azure/keyvault-secrets";
import { CredentialStore } from "creditcrypt";
import { azureKeyVault } from "creditcrypt/azure-key-vault";

const client = new SecretClient(
  "https://my-vault.vault.azure.net",
  new DefaultAzureCredential(),
);
const store = new CredentialStore(azureKeyVault(client), "my-cli");
```

Grant get, set, list and delete permissions for the operations you use. Listing iterates secret properties. Removal waits for deletion to finish and leaves soft-deleted secrets subject to the vault recovery policy. Reusing a deleted name may require recovery.

## Custom backend

Implement `CredentialBackend` with three async methods. Optionally implement `validate(value, field)` to reject unsupported names with a TypeError or RangeError, and `list(prefix)` to yield matching IDs. Calling store.list() without this capability rejects. The following in-memory example is useful for tests.

```ts
import { CredentialStore, type CredentialBackend } from "creditcrypt";

const values = new Map<string, string>();
const backend: CredentialBackend = {
  async get(key) {
    return values.get(key) ?? null;
  },
  async set(key, value) {
    values.set(key, value);
  },
  async *list(prefix) {
    for (const key of values.keys()) if (key.startsWith(prefix)) yield key;
  },
  async remove(key) {
    return values.delete(key);
  },
};
const store = new CredentialStore(backend);
```

## Security

The selected provider handles storage and encryption. Use its permissions to restrict access. Namespaces group credentials and provide no access control. Keep private information out of names, logs, issue reports, and SDK traces.

Please report suspected vulnerabilities privately using the [security policy](https://github.com/vaibhavpandeyvpz/credicrypt/blob/main/SECURITY.md).

## Development

- `npm ci` installs the development dependencies.
- `npm run check` checks types, runs isolated tests with per-file 100% coverage thresholds, and builds ESM and declarations into `dist/`.
- `npm run test:native` writes a temporary credential to the current user's real vault under a random namespace, then removes it. It may prompt for access.
- CI runs both suites on Windows, Linux, and macOS. Unit tests mock the native binding and cloud clients. No cloud account is required.
- `npm run format:check` checks formatting. Run `npm run format` to apply it.

See [Contributing](https://github.com/vaibhavpandeyvpz/credicrypt/blob/main/CONTRIBUTING.md) for local setup, [Releases](https://github.com/vaibhavpandeyvpz/credicrypt/blob/main/RELEASING.md) for npm publishing, and the [issue tracker](https://github.com/vaibhavpandeyvpz/credicrypt/issues) for bugs and feature requests.

## License

[MIT](https://github.com/vaibhavpandeyvpz/credicrypt/blob/main/LICENSE) © 2026 Vaibhav Pandey.
