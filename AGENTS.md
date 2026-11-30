# University OS development

- Work on `feature/multiuser-freemium`. Do not modify or merge into `main` without an explicit new instruction.
- Preserve existing local edits. Inspect `git status` before changing files.
- Payments and public deployment are disabled. Do not activate checkout, publish, deploy functions, or change remote infrastructure unless explicitly requested.
- `main` and Git history may contain personal academic data. Do not rewrite history or treat the repository as sanitized.

## Commands

- Node.js 22+: `npm ci`
- Local build: `npm run build`
- Local preview: `npm run dev` (127.0.0.1:8765 only); demo at `/demo.html`
- Regression, deletion handler and PostgreSQL/RLS tests: `npm test`
- Browser setup: `npx playwright install chromium webkit`
- Actual browser tests: `npm run test:browser`
- All checks: `npm run check`

## Boundaries

- `app.js` uses the locked Supabase SDK and is bundled by esbuild. Serve `dist/`, not the repository root.
- `demo.html` is a standalone localStorage demo. Keep its CSS in parity with `index.html`; demo plan changes never grant real entitlements.
- Cloud workspace writes must remain account scoped and compare `updated_at`. Do not replace conditional updates with upserts or blindly retry conflicts.
- Authentication callbacks must stay synchronous. Stale reads/writes from a previous session must not repopulate another account's UI.
- Account deletion runs in `supabase/functions/delete-account/`; verify caller and password server-side, then delete only that user. Never expose service-role keys or delete workspace data before account deletion succeeds.
- `config.local.js`, `.env*`, `node_modules/`, `dist/` and test artifacts stay untracked. Only public Supabase configuration belongs in browser files.
- Browser tests use the real SDK with mocked HTTP; PGlite tests execute actual SQL with a stub auth schema. Neither proves a hosted Supabase configuration works. Follow `BETA_TEST_PLAN.md` for remaining live verification.
