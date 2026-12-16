import { platform } from "node:os";
import { AsyncEntry, findCredentialsAsync } from "@napi-rs/keyring";
import type { CredentialBackend } from "./index.js";
import { providerValidator } from "./names.js";

// Windows compares target names without regard to case. Keep the displayed
// username literal and distinguish case in the internal lookup target.
function windowsTarget(value: string) {
  return value.replace(
    /[^a-z0-9_-]/gu,
    (char) => "%" + Buffer.from(char).toString("hex") + "%",
  );
}

// Group each namespace under its own native service. Keep v1 IDs accessible.
function entry(key: string) {
  const boundary = key.indexOf("--", "creditcrypt--".length);
  const service = boundary < 0 ? "creditcrypt" : key.slice(0, boundary);
  const account = boundary < 0 ? key : key.slice(boundary + 2);
  if (boundary >= 0 && platform() === "win32") {
    return AsyncEntry.withTarget(
      windowsTarget(account) + "." + windowsTarget(service),
      service,
      account,
    );
  }
  return new AsyncEntry(service, account, {
    linux: { store: "secret-service" },
  });
}
export function nativeBackend(): CredentialBackend {
  return {
    validate: providerValidator("Native vault", /^[^*\p{Cc}]+$/u, 513),
    async *list(prefix) {
      const service = prefix.slice(0, -2);
      const target = platform() === "win32" ? windowsTarget(service) : service;
      for (const { account } of await findCredentialsAsync(target))
        yield prefix + account;
    },
    get: (key) => entry(key).getPassword(),
    set: (key, password) => entry(key).setPassword(password),
    remove: (key) => entry(key).deleteCredential(),
  };
}
