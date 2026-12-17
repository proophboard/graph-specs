# Testing

## Automated tests (`npm test`)

Vitest, colocated `*.test.ts` files. Tests that touch the filesystem create an isolated directory with
`mkdtemp(join(tmpdir(), "gs-"))` and delete it afterwards. They never write inside the repo.

## Fixtures

`fixtures/<name>/` contains small, committed specs repos (config plus `specs/`). Tests copy a fixture
into a temp dir when they need realistic content (see `src/core/fixtures.test.ts`). Add new fixtures
here when a feature needs specific content, e.g. broken links.

## Manual testing: sandbox

```sh
npm run sandbox              # fixtures/basic -> .temp/sandbox, then serve it
npm run sandbox -- basic -p 5000
```

The script rebuilds the node code, recreates `.temp/sandbox` from the fixture on every run, and starts the
CLI with that directory as working directory. Edit files in `.temp/sandbox/specs` to watch live updates in
the UI. To try `init` instead, use an empty directory under `.temp/`.

For UI development run `npm run sandbox` (API on :4321) and, in another terminal, `npm run dev:web`.

## Conventions

- `.temp/` is gitignored scratch space. Anything meant to be reused belongs in `fixtures/`.
- Never run the CLI against the repo root for testing; use the sandbox.
