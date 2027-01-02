# Contributing to ExamSlice

Thank you for your interest in contributing to **ExamSlice**!

## Development Setup

Requirements:
- Node.js `>=22.13.0` (required by Studio’s PDF renderer)
- pnpm `>= 9` (repo uses `pnpm@11`)

```bash
pnpm install
pnpm check-types
pnpm test
pnpm build
pnpm dev
```

Studio downloads and verifies the models on first use. For local development with
pre-downloaded models, place the required artifacts listed in `models/manifest.json`
under `models/` before starting Vite. Studio enables Local Dev when the files match
their expected sizes.

## Workspace Structure

- `packages/core` (`@examslice/core`) — Pure TypeScript geometry, ordering, anti-merge, grouping & box editors (zero runtime dependencies, must remain Node & browser compatible).
- `packages/webgpu` (`@examslice/webgpu`) — Browser WebGPU/WASM ONNX runtime, OPFS cache, Web Worker, BYOK VLM refiner & Pro Cloud client.
- `packages/examslice` (`examslice`) — Public unified SDK entry package (`examslice` and `examslice/worker`).
- `apps/studio` (`@examslice/studio`) — Local-first Vite + React interactive workbench.

## Ground Rules

1. **Never commit binary model weights or private exam scans**: `.onnx`, `.txt` dicts, `.pth`, `.pt`, and student papers containing PII must never be committed to Git. Host open Apache-2.0 model artifacts on Hugging Face / ModelScope and update `models/manifest.json` with exact `sizeBytes` and `sha256`.
2. **Apache-2.0 dependency hygiene**: Do not introduce AGPL or GPL runtime dependencies or model weights into default packages.
3. **Strict TypeScript**: Keep `"strict": true` and `"noUncheckedIndexedAccess": true` passing across all workspaces without `any`.
4. **Conventional Commits**: Use `<type>(<scope>): <subject>` (e.g. `feat(core): ...`, `fix(webgpu): ...`, `docs(readme): ...`).
5. **Changesets**: For user-facing package changes under `packages/*`, run `pnpm changeset` to record a release note.

## Pull Request Checklist

- [ ] `pnpm check-types` passes cleanly
- [ ] `pnpm test` passes with unit tests covering new behavior
- [ ] `pnpm build` succeeds across all packages and `apps/studio`
- [ ] No binary weights, secrets, or student PII included

## Releasing Packages to npm

Releases are automated via `.github/workflows/release.yml` (supports npm Provenance on public repos):

1. Bump versions with `pnpm changeset` && `pnpm version-packages` (or update `packages/*/package.json` for initial `0.1.0`).
2. Commit and push to `main`.
3. Tag and push: `git tag v0.1.0 && git push origin v0.1.0`.
4. GitHub Actions validates types/tests/build, publishes `@examslice/core`, `@examslice/webgpu`, and `examslice` in order, and creates a GitHub Release.
