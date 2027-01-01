# CI and dependency-review setup

## Pull-request comments
The PR Information job requires both `issues: write` and `pull-requests: write`
permissions to post a summary comment. The workflow grants those permissions only
to that job; other jobs retain read-only token permissions.

## GitHub Dependency Review
The Dependency Review action requires GitHub's repository Dependency Graph feature.
Enable it in **Settings → Security → Code security and analysis**, then add the
repository Actions variable:

```text
DEPENDENCY_GRAPH_ENABLED=true
```

Until that feature is enabled, the Dependency Review job is skipped rather than
failing with GitHub's "Dependency review is not supported" response.

This does not replace the separate `pnpm audit --audit-level=moderate` job in
`.github/workflows/ci.yml`. A failed package audit remains a release blocker and
must be resolved through dependency updates and verification; do not disable or
weaken the audit threshold merely to obtain a green workflow.
