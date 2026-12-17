import { platform } from "node:os";
import { AsyncEntry } from "@napi-rs/keyring";
import type { CredentialBackend } from "./index.js";
import { providerValidator } from "./names.js";
import { nativeKeys, windowsTarget } from "./native-keys.js";

function entry(key: string) {
  const boundary = key.lastIndexOf(":");
  if (boundary < 1 || boundary === key.length - 1)
    throw new TypeError("Expected a native service:account key");
  const service = key.slice(0, boundary);
  const account = key.slice(boundary + 1);
  if (platform() === "win32") {
    return AsyncEntry.withTarget(windowsTarget(key), service, account);
  }
  return new AsyncEntry(service, account, {
    linux: { store: "secret-service" },
  });
}

export function nativeBackend(): CredentialBackend {
  return {
    separator: ":",
    validate: providerValidator("Native vault", /^[^*\p{Cc}]+$/u, 513),
    list: nativeKeys,
    get: (key) => entry(key).getPassword(),
    set: (key, password) => entry(key).setPassword(password),
    remove: (key) => entry(key).deleteCredential(),
  };
}
