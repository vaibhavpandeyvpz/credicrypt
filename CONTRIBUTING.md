# Contributing to creditcrypt

Use the [issue tracker](https://github.com/vaibhavpandeyvpz/credicrypt/issues) for bugs and feature requests. For vulnerabilities, follow [SECURITY.md](SECURITY.md).

## Local setup

Use Node.js 24 and npm for development. CI also tests Node.js 22 and 26.

```sh
git clone https://github.com/vaibhavpandeyvpz/credicrypt.git
cd credicrypt
npm ci
npm run check
npm run format:check
```

`npm run check` runs the TypeScript checks, unit tests with coverage, and package build. Tests use mock clients and require no cloud credentials. To rerun a suite during development, use a command such as `npm test -- test/list.test.ts --no-coverage`.

Run `npm run test:native` to exercise the current user's real credential vault. It uses random namespaces, temporary values, and cleanup in a finally block. On Linux, unlock a Secret Service provider in your D-Bus session. CI creates a temporary session for this test.

## Pull requests

- Describe the behavior change and include a regression test for fixes.
- Keep all four coverage metrics at 100% per source file. Test unavailable stores, access errors and missing entries separately.
- Keep provider SDKs behind subpath imports and optional peer dependencies. Update the README when interfaces, provider requirements or examples change.
- Use fictional test credentials. Remove sensitive names, tokens, account IDs and raw SDK responses from diagnostics.
- Run `npm run format`, `npm run check` and, for native changes, `npm run test:native`. Use `npm pack --dry-run` to inspect changes to package contents.

Maintainers publish from version tags using the [release workflow](RELEASING.md).
