# Pingu Music

## Agent skills

### Issue tracker

GitHub Issues (`PHMC315/pingu-music`) via `gh` CLI. See `docs/agents/issue-tracker.md`.

### Triage labels

Default canonical triage labels (`needs-triage`, `needs-info`, `ready-for-agent`, `ready-for-human`, `wontfix`). See `docs/agents/triage-labels.md`.

### Domain docs

Single-context layout (`GLOSSARY.md` and `docs/adr/` at the repo root). See `docs/agents/domain.md`.

### Coding standards

Review-time Android and UI standards live in `CODING_STANDARDS.md`.

### Codebase graph (graphify)

Before broad file searches or multi-file reads, check `graphify-out/GRAPH_REPORT.md` or run `graphify query "<question>"`, `graphify explain "<symbol>"`, `graphify path "<A>" "<B>"`. Rebuild with `graphify update .` (zero LLM cost; git hooks do it on commit).

### Local environment (Windows)

Run `npm.cmd` / `npx.cmd` in PowerShell 5.1; Android builds require `ANDROID_HOME`, `NDK_HOME`, and `npm.cmd run android:patch` after `tauri android init`.
