# Publishing creditcrypt

[Publish to npm](.github/workflows/publish.yml) runs on pushed version tags. For example, package version `0.1.0` accepts `v0.1.0` or `0.1.0`. Use one tag per release. Stable versions publish to `latest` and prereleases such as `v0.2.0-rc.1` publish to `next`.

## Configure publishing

Protect release tags in GitHub so only authorized maintainers can create them. Review workflow changes before tagging. Use GitHub-hosted runners for publishing.

1. For a first publication without a trusted publisher, configure a temporary GitHub Actions secret named `NPM_TOKEN`. Use a short-lived granular npm token authorized to create the public package and publish noninteractively. Revoke the token and remove the secret after bootstrap. Alternatively, publish the initial package interactively with npm and start tag automation on the next version.
2. In npm's settings for `creditcrypt`, add a [GitHub Actions trusted publisher](https://docs.npmjs.com/trusted-publishers/) with owner `vaibhavpandeyvpz`, repository `credicrypt`, workflow filename `publish.yml` and no environment. Allow direct `npm publish`. Staged publishing alone will not run this release flow.
3. With trusted publishing configured, leave `NPM_TOKEN` unset. The publish job requests an OIDC identity and publishes with provenance. Keep the package repository URL aligned with the GitHub repository.

## Prepare a release

Start from a clean checkout of the intended release commit. Review the version, changes and package contents.

```sh
npm ci
npm run format:check
npm run check
npm run test:native
npm pack --dry-run
```

For a version bump, use `npm version patch --no-git-tag-version` or the desired semantic version, then commit both package files and merge the changes. When the version is already correct, tag that commit directly.

```sh
git tag -a v0.1.0 -m "Release 0.1.0"
git push origin v0.1.0
```

## Verify the release

Watch [GitHub Actions](https://github.com/vaibhavpandeyvpz/credicrypt/actions/workflows/publish.yml). All nine CI combinations must succeed. The publish job checks the package name and version inside the tested tarball before publishing it without lifecycle scripts.

Check the package and distribution tags with `npm view creditcrypt version dist-tags`. Review the package page for provenance. Published npm versions are immutable. If a job failed after upload, check the registry before retrying. Use a new version for corrections.
