<!-- port-overrides:begin -->
```port-overrides
checks.run-visual-check = infrastructure  # Electron binary download fails in CI before any test runs; not caused by code changes
checks.visual-required = infrastructure  # Downstream of run-visual-check; same transient CI infrastructure failure
```
<!-- port-overrides:end -->
