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

The namespace is optional. Omit it to use just the service and account. Pick a stable namespace when multiple applications share a vault.

```ts
const direct = new CredentialStore(nativeBackend());
const app = new CredentialStore(nativeBackend(), "hooman");

// Windows targets for the same service and account
// direct.get("crypt", "encryption_key") → crypt:encryption_key
// app.get("crypt", "encryption_key")    → hooman:crypt:encryption_key
```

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

`new CredentialStore(backend, namespace?)` identifies each secret by namespace, service, and account. The value is a single nonempty string. Omitting the namespace adds no prefix. Passing `"default"` explicitly creates a distinct namespace. An empty string is invalid.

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

A namespaced store returns only entries for that namespace. An unscoped store returns only two-part names. **Other applications can use the same names.** Use a distinct namespace to reduce collisions and check entries before updating or removing them.

Listing inspects metadata and returns only service and account names. A listed secret may have no readable version. Native enumeration uses Windows `cmdkey.exe`, macOS `/usr/bin/security` or Linux `/usr/bin/busctl` with JSON support. These tools may inspect metadata across the vault before filtering. Reads, writes and removals use the native binding directly.

## Names and validation

Names follow **[namespace →] service → account**. The backend determines the separator. No library name is added. Here are the resulting names for service `crypt` and account `encryption_key`.

| Backend                                 | With namespace `hooman`                          | Without a namespace                       |
| --------------------------------------- | ------------------------------------------------ | ----------------------------------------- |
| Windows Credential Manager              | `hooman:crypt:encryption_key`                    | `crypt:encryption_key`                    |
| macOS Keychain and Linux Secret Service | Service `hooman:crypt`, account `encryption_key` | Service `crypt`, account `encryption_key` |
| AWS Secrets Manager                     | `hooman/crypt/encryption_key`                    | `crypt/encryption_key`                    |
| AWS SSM Parameter Store                 | `/hooman/crypt/encryption_key`                   | `/crypt/encryption_key`                   |
| Google Cloud Secret Manager             | `hooman--crypt--encryption_key`                  | `crypt--encryption_key`                   |
| Azure Key Vault (use `encryption-key`)  | `hooman--crypt--encryption-key`                  | `crypt--encryption-key`                   |

Use `credentialId(service, account, namespace?, backend?)` to preview a logical key. Without a backend it uses `--`. Pass `undefined` for an omitted namespace when supplying a backend. Windows escapes uppercase letters and some special characters in its internal target to keep case-sensitive names distinct. The account field stays literal.

All names and secrets must be nonempty, well-formed Unicode strings without NUL. Each name component must exclude the backend's separator. With `--`, leading and trailing hyphens are also reserved. Secrets may contain separators. The following limits apply to the full logical ID, including separators.

| Backend               | Allowed characters per name component          |                Maximum ID length |
| --------------------- | ---------------------------------------------- | -------------------------------: |
| Native                | Unicode except control characters, `*` and `:` | 513 UTF-16 units (library limit) |
| AWS Secrets Manager   | ASCII letters, digits and `_+=.@-`             |                              512 |
| AWS SSM               | ASCII letters, digits and `_.-`                |                             1011 |
| Google Secret Manager | ASCII letters, digits and `_-`                 |                              255 |
| Azure Key Vault       | Lowercase ASCII letters, digits and `-`        |                              127 |

SSM reserves top-level names beginning with `aws` or `ssm`, regardless of case. Azure identifiers are case-insensitive. Use lowercase and choose a hyphenated account explicitly. Invalid names are rejected without silently replacing characters. Provider-specific payload and environment limits still apply.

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

Implement `CredentialBackend` with three async methods. Optionally implement `validate(value, field)` to reject unsupported names with a TypeError or RangeError, and `list(prefix)` to yield matching IDs. Calling `store.list()` without this capability rejects. The default key format is `service--account` or `namespace--service--account`. Set `separator` to `":"` or `"/"` to change it and `root` to `"/"` for absolute paths. The list prefix can be empty. The following in-memory example is useful for tests.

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
