export interface Credential {
  service: string;
  account: string;
}
export interface ListOptions {
  service?: string;
  account?: string;
  search?: string;
  limit?: number;
}

/** Keys are resource IDs. Reject on provider failure, including access denied. */
export interface CredentialBackend {
  readonly separator?: "--" | "/" | ":";
  readonly root?: "/";
  get(key: string): Promise<string | null>;
  set(key: string, password: string): Promise<void>;
  remove(key: string): Promise<boolean>;
  /** Validate individual names and the complete resource ID before I/O. */
  validate?(
    value: string,
    field: "namespace" | "service" | "account" | "key",
  ): void;
  /** Yield resource IDs, following provider pagination. */
  list?(prefix: string): AsyncIterable<string> | Promise<Iterable<string>>;
}

function validate(value: string, field: string) {
  if (
    typeof value !== "string" ||
    !value.length ||
    value.includes("\0") ||
    !value.isWellFormed()
  )
    throw new TypeError(
      field + " must be a nonempty Unicode string without NUL",
    );
}

function name(
  value: string,
  field: "namespace" | "service" | "account",
  backend?: CredentialBackend,
) {
  validate(value, field);
  const separator = backend?.separator ?? "--";
  if (separator === "--" ? /^-|-$|--/.test(value) : value.includes(separator))
    throw new TypeError(
      field + " conflicts with the reserved separator " + separator,
    );
  backend?.validate?.(value, field);
  return value;
}

function prefix(namespace?: string, backend?: CredentialBackend) {
  const root = backend?.root ?? "";
  return namespace === undefined
    ? root
    : root +
        name(namespace, "namespace", backend) +
        (backend?.separator ?? "--");
}

function resource(
  base: string,
  service: string,
  account: string,
  backend?: CredentialBackend,
) {
  const key =
    base +
    name(service, "service", backend) +
    (backend?.separator ?? "--") +
    name(account, "account", backend);
  backend?.validate?.(key, "key");
  return key;
}
/** Use the same backend as the store to format provider-specific IDs. */
export function credentialId(
  service: string,
  account: string,
  namespace?: string,
  backend?: CredentialBackend,
): string {
  return resource(prefix(namespace, backend), service, account, backend);
}

export class CredentialStore {
  readonly #backend: CredentialBackend;
  readonly #prefix: string;
  constructor(backend: CredentialBackend, namespace?: string) {
    this.#backend = backend;
    this.#prefix = prefix(namespace, backend);
  }
  #key(service: string, account: string) {
    return resource(this.#prefix, service, account, this.#backend);
  } /** Returns null when the credential is absent. */
  async get(service: string, account: string): Promise<string | null> {
    return this.#backend.get(this.#key(service, account));
  }
  /** Creates or replaces the password. */
  async set(service: string, account: string, password: string): Promise<void> {
    validate(password, "password");
    return this.#backend.set(this.#key(service, account), password);
  }
  /** Returns false when the credential was already absent. */
  async remove(service: string, account: string): Promise<boolean> {
    return this.#backend.remove(this.#key(service, account));
  }
  /** Exact filters and case-insensitive substring search, in provider order. */
  async list(options: ListOptions = {}): Promise<Credential[]> {
    if (!this.#backend.list)
      throw new Error("Backend does not support listing");
    const { service, account, search = "", limit } = options;
    if (limit !== undefined && (!Number.isSafeInteger(limit) || limit < 0))
      throw new RangeError("limit must be a nonnegative safe integer");
    if (service !== undefined) name(service, "service", this.#backend);
    if (account !== undefined) name(account, "account", this.#backend);
    const query = search.toLowerCase();
    if (limit === 0) return [];
    const seen = new Set<string>();
    const matches: Credential[] = [];
    for await (const key of await this.#backend.list(this.#prefix)) {
      if (!key.startsWith(this.#prefix) || seen.has(key)) continue;
      const parts = key
        .slice(this.#prefix.length)
        .split(this.#backend.separator ?? "--");
      if (parts.length !== 2) continue;
      const s = parts[0]!,
        a = parts[1]!;
      try {
        this.#key(s, a);
      } catch (error) {
        if (error instanceof TypeError || error instanceof RangeError) continue;
        throw error;
      }
      if (service !== undefined && s !== service) continue;
      if (account !== undefined && a !== account) continue;
      if (!s.toLowerCase().includes(query) && !a.toLowerCase().includes(query))
        continue;
      seen.add(key);
      matches.push({ service: s, account: a });
      if (matches.length === limit) break;
    }
    return matches;
  }
}
