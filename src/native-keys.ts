import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { platform } from "node:os";
import { join } from "node:path";

const execute = promisify(execFile);
async function metadata(command: string, ...args: string[]) {
  const { stdout } = await execute(command, args, {
    windowsHide: true,
    maxBuffer: 16 * 1024 * 1024,
  });
  return stdout;
}

// Windows folds target case. Preserve literal separators and encode characters
// that would otherwise collide or depend on the console code page.
export function windowsTarget(value: string) {
  return value.replace(
    /[^a-z0-9_:.@-]/gu,
    (char) => "%" + Buffer.from(char).toString("hex") + "%",
  );
}

async function* windows() {
  const listing = await metadata(
    join(process.env.SystemRoot!, "System32", "cmdkey.exe"),
    "/list",
  );
  for (const match of listing.matchAll(/LegacyGeneric:target=([^\r\n]+)/g)) {
    const target = match[1]!;
    const key = target.replace(/%([0-9a-f]+)%/g, (_, hex) =>
      Buffer.from(hex, "hex").toString(),
    );
    if (windowsTarget(key) === target) yield key;
  }
}

// security prints ordinary strings quoted and binary/UTF-8 blobs as hex.
function attribute(record: string, field: string) {
  const match = record.match(
    new RegExp('^\\s*"' + field + '"<blob>=(?:0x([a-fA-F0-9]+)|"(.*)")', "m"),
  );
  if (!match) return;
  return match[1] ? Buffer.from(match[1], "hex").toString() : match[2];
}

async function* mac() {
  const listing = await metadata("/usr/bin/security", "dump-keychain");
  for (const record of listing.split(/^keychain: /m)) {
    if (!/^class: "genp"/m.test(record)) continue;
    const service = attribute(record, "svce"),
      account = attribute(record, "acct");
    if (service && account && !account.includes(":"))
      yield service + ":" + account;
  }
}

const destination = "org.freedesktop.secrets";
async function bus(method: string, ...args: string[]) {
  const result = await metadata(
    "/usr/bin/busctl",
    "--user",
    "--json=short",
    method,
    destination,
    ...args,
  );
  return JSON.parse(result).data;
}

async function* linux() {
  const paths: string[][] = await bus(
    "call",
    "/org/freedesktop/secrets",
    "org.freedesktop.Secret.Service",
    "SearchItems",
    "a{ss}",
    "0",
  );
  for (const path of paths.flat()) {
    const { service, username } = await bus(
      "get-property",
      path,
      "org.freedesktop.Secret.Item",
      "Attributes",
    );
    if (service && username && !username.includes(":"))
      yield service + ":" + username;
  }
}

// The keyring binding can search only one exact service and returns passwords.
// Query OS metadata instead so discovery spans services without fetching values.
export async function* nativeKeys(prefix: string) {
  const os = platform();
  const keys = os === "win32" ? windows() : os === "darwin" ? mac() : linux();
  for await (const key of keys) if (key.startsWith(prefix)) yield key;
}
