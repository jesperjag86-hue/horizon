# Plan: make the repo easier to maintain

**Status:** in progress · **Way of working:** one step at a time, each step its own commit, tests green after every step.

## Where we are

The repo works, but it grew fast and it shows:

| Area | Today | Problem |
|---|---|---|
| Checks | ~120 tests (52 Horizon, ~66 Python), run only by hand | Nothing stops a broken commit; no linting or formatting at all (no ESLint/Prettier, no Ruff) |
| Ways to run | 17 npm scripts, a Makefile, `docker.sh`, `demo-start.sh`, `demo-setup.ts` | Three front doors; the same command exists in two places |
| Secrets and keys | Generated in three places: `demo-setup.ts`, `docker.sh`, `make k8s-secrets` | A new key (like `INBOX_TOKEN`) must be added three times |
| First-start data | `prisma/seed.ts` and `scripts/bootstrap.ts` | Two scripts that create the admin and API keys |
| Python | 5 separate uv projects, 5 lock files | Same dependencies locked five times; five places to update |
| Stand-alone demo | `demo/` (577-line `demo.ts` + 915-line generated HTML, committed) | A third copy of the board's behaviour, with no mail handler; drifts from the real app |
| Old tools | `npm run simulate` creates tasks directly | Breaks the rule "every PDF comes through the mailbox" |
| Settings | Each service has its `.env.example`, plus `docker/.env.example`, plus the k8s ConfigMap | No single list of settings; a wrong or missing value is found late |
| Docs | `README.md` (364 lines) does everything; plans mix "to do" and "built" | Hard to find things; docs go stale |
| Dependencies | Updated by hand | Next.js, Auth.js beta, Python packages and base images age silently |

## Steps

Ordered so that each step makes the next one safer. Steps 1–2 first: they protect everything after.

### 1. Automatic checks on every push (CI)
GitHub Actions workflow that runs on every push and pull request:
- Horizon: type check, tests, build
- Python: tests for all packages
- Docker: build all six images; render both Kustomize overlays

**Done when:** a red/green check shows on GitHub for every commit.

### 2. Linting and formatting
- Horizon: ESLint (Next.js rules) + Prettier
- Python: Ruff (lint + format)
- One command `make lint` / `make format`; CI runs `make lint`
- Format the whole repo once, in its own commit (so real changes stay readable in history)

**Done when:** `make lint` is clean and CI enforces it.

### 3. One front door for commands ✅ done
*Done: the Makefile is the only front door, and every command runs in Docker (`make up`, `make dev` with live reload, `make test`, …). Only Docker and make are needed on the machine.*

- The Makefile becomes the one place: `make dev`, `make test`, `make lint`, `make up`, `make k8s-deploy`, …
- `package.json` keeps only what Node itself needs (`dev`, `build`, `test`, `postinstall`); the `docker:*` and `demo:*` scripts go
- `make help` lists everything; the README points there

**Done when:** every task has exactly one command, documented once.

### 4. One source for secrets and first-start data — mostly done by step 3
*Done in step 3: `demo-setup.ts` and `prisma/seed.ts` are gone. Secrets are generated in one place (`scripts/docker.sh` → `docker/.env`); Kubernetes copies them from there. Left: make the list of secret names live in one place (today in `docker/.env.example` and the Makefile's `SECRET_KEYS`).*

- One script generates all secrets and API keys; Docker (`docker/.env`), the local demo (the `.env` files) and Kubernetes (`secrets.env`) all take them from it
- `prisma/seed.ts` is replaced by `scripts/bootstrap.ts` (one way to create the admin, demo accounts and API keys)
- The local demo starts using migrations instead of `db push`, like Docker and Kubernetes

**Done when:** adding a new secret is a one-line change.

### 5. One Python workspace
- `ai-applications/` becomes a single uv workspace: one lock file, one `uv sync`, one `uv run pytest` for all five packages
- The four Dockerfiles share one pattern (or one Dockerfile with a build argument for the app)

**Done when:** one lock file; updating a dependency is one command.

### 6. Remove what no longer fits
- ~~`npm run simulate`~~: removed in step 3
- Stand-alone demo (`demo/`): **decision needed** — either
  - (a) remove it: the Docker setup is now the demo (`make up`), or
  - (b) keep it, but stop committing the generated HTML (build it in CI)
- Check for unused code and files (e.g. `lib/taskColor.ts` vs `lib/board.ts`)

**Done when:** every file in the repo is used.

### 7. Settings checked at start, listed in one place
- Horizon: settings parsed and validated at start (zod); a missing or wrong value stops the start with a clear message
- Python: the same with pydantic-settings, replacing the hand-written parsing in `config.py`
- One settings reference (`docs/configuration.md`): every variable, which service, default, secret or not

**Done when:** a typo in a setting fails at start, not in the middle of a task.

### 8. Docs that are easy to find and keep current
- `README.md` short: what Horizon is, the TL;DR and business case, quick start, links
- `docs/`: architecture (one diagram of the flow), running locally, Docker, Kubernetes, the API, configuration, operations (backups, reset)
- `plans/`: only open plans; built parts move to `docs/`
- `CONTRIBUTING.md`: how to set up, test, and what a commit must pass

**Done when:** the README fits on one screen and each topic lives in one place.

### 9. An end-to-end test of the whole flow
- One Playwright test against `make up`: log in → reset demo → a mail becomes a ready task → open in the AI app → store → task is completed
- Runs in CI (step 1)

**Done when:** the flow I checked by hand so far is checked on every push.

### 10. Dependency updates and releases
- Dependabot (or Renovate) for npm, uv, Docker base images and GitHub Actions, grouped weekly
- Image versions: CI builds and pushes the six images to GitHub Container Registry on a version tag (`v0.2.0`); the production overlay uses those tags

**Done when:** updates arrive as pull requests, and a release is one git tag.

### Optional, later: folder layout
Move the dashboard into its own folder (`horizon/` or `apps/dashboard/`) and Docker + Kubernetes into `deploy/`, so the root holds only top-level files. Large move, little functional gain — only worth it if the repo keeps growing.

## Open decisions
1. Stand-alone demo: remove (a) or keep with a CI build (b)? (step 6)
2. ESLint + Prettier, or Biome (one faster tool)? Recommendation: ESLint + Prettier, the Next.js default. (step 2)
3. Should `main` be protected (changes only through pull requests with green CI)? (step 1)
