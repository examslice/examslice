## Summary

<!-- Briefly describe what this PR changes and why. -->

## Type of Change

- [ ] Bug fix (`fix`)
- [ ] New feature (`feat`)
- [ ] Documentation (`docs`)
- [ ] Refactor / chore (`refactor` / `chore`)

## Verification Checklist

- [ ] `pnpm check-types` passes with zero errors
- [ ] `pnpm test` passes (and includes unit tests for new behavior)
- [ ] `pnpm build` succeeds across all packages and `apps/studio`
- [ ] No binary model weights (`.onnx`, `.pt`), secrets, or student PII committed
- [ ] Added a changeset (`pnpm changeset`) if modifying public `packages/*` APIs
