# Release

OpenLoop releases are driven by `package.json.version`.

## Version Source Of Truth

- Update `package.json.version` and `package-lock.json` together before merging
  a release change.
- `openloop -V` and `openloop --version` read `package.json.version` through the
  published CLI wrapper.
- Do not run `npm version` inside CI to rewrite the package version from a tag;
  the tag is derived from the package version instead.

## Automated Release Flow

`.github/workflows/publish.yml` runs after pushes to `main` and can also be run
manually with `workflow_dispatch`.

When a release is needed, the workflow:

1. reads the package name and version from `package.json`;
2. derives the Git tag as `v<version>`;
3. runs format, build, typecheck, test, lint, package dry-run, and a CLI version
   check;
4. creates the missing Git tag without moving an existing tag;
5. publishes the npm package through GitHub Actions OIDC trusted publishing, or
   through a repository `NPM_TOKEN` secret if that fallback is configured;
6. creates the GitHub Release for the tag with generated release notes.

A normal push that does not change `package.json.version` is skipped only when
the matching Git tag, GitHub Release, and npm package version already exist. If
a previous release attempt created only part of that state, the next `main` push
or a manual dispatch continues the release without moving an existing tag.

## npm Authentication Setup

The preferred setup is npm trusted publishing. The repository workflow is ready
for it, but npm also needs one package-level setting outside the repository:

- package: `@lijingda/openloop`
- publisher: GitHub Actions
- workflow filename: `publish.yml`
- allowed action: `npm publish`

The workflow grants `id-token: write` and uses Node 24 so npm can authenticate
with OIDC during `npm publish`.

If trusted publishing is not configured yet, add an npm automation token as the
GitHub repository secret `NPM_TOKEN`. The publish step passes it as
`NODE_AUTH_TOKEN`; when the secret is absent, npm can still use the OIDC trusted
publishing path.
