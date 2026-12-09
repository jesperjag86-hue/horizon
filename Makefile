# Horizon: every command, in one place. Everything runs in Docker:
# you need Docker Desktop and make, nothing else (no Node, npm, Python or uv).
#
#   make up        start everything (production images)
#   make dev       start everything for development (code changes reload)
#   make test      run all tests
#   make help      all commands

COMPOSE     := docker compose -f deploy/docker/docker-compose.yml --env-file deploy/docker/.env
DEV         := docker compose -f deploy/docker/docker-compose.yml -f deploy/docker/docker-compose.dev.yml --env-file deploy/docker/.env
# A one-off container from the development images, with your source mounted
RUN_HORIZON := $(DEV) run --rm --no-deps horizon
RUN_PYTHON  := $(DEV) run --rm --no-deps horse
PY_PACKAGES := shared horse

.DEFAULT_GOAL := help
.PHONY: help up dev down logs ps reset shell \
        test test-horizon test-python typecheck migration studio hiro-db hippo-db hare-db env images

help: ## Show all commands
	@awk 'BEGIN {FS = ":.*## "} /^## / {printf "\n%s\n", substr($$0, 4)} /^[a-z0-9-]+:.*## / {printf "  make %-14s %s\n", $$1, $$2}' $(MAKEFILE_LIST)
	@echo

## Run
up: ## Start everything with the production images
	@bash deploy/docker/stack.sh up
dev: ## Start everything for development: source mounted, code changes reload
	@bash deploy/docker/stack.sh dev
down: ## Stop everything (data is kept)
	@bash deploy/docker/stack.sh down
logs: ## Follow the logs (one service: make logs s=hare-runs)
	@bash deploy/docker/stack.sh logs $(s)
ps: ## Show the containers and their health
	@bash deploy/docker/stack.sh ps
reset: ## Stop everything and DELETE all data (asks first)
	@bash deploy/docker/stack.sh reset
shell: ## Open a shell in a running container: make shell s=horizon
	@test -n "$(s)" || { echo "Which container? make shell s=horizon|hiro-runs|hippo-runs|hare-runs|horse|mailhandler"; exit 1; }
	$(DEV) exec $(s) sh

## Develop (in Docker)
env:
	@bash deploy/docker/stack.sh setup
test: test-horizon test-python ## Run all tests
test-horizon: env ## Run Horizon's tests
	$(RUN_HORIZON) node_modules/.bin/vitest run
test-python: env ## Run the AI apps' tests (HIRO, HIPPO, HARE and the mail handler: in their own projects)
	$(RUN_PYTHON) sh -c 'for p in $(PY_PACKAGES); do echo "== $$p"; in-package $$p pytest -q || exit 1; done'
typecheck: env ## Type-check Horizon
	$(RUN_HORIZON) node_modules/.bin/tsc --noEmit
migration: env ## Create a database migration after changing dashboard/prisma/schema.prisma: make migration name=add_x
	@test -n "$(name)" || { echo "Give it a name: make migration name=add_priority"; exit 1; }
	@# The SQL from the existing migrations to the schema (works without an interactive
	@# terminal); make up / make dev apply it (horizon-migrate runs prisma migrate deploy).
	$(RUN_HORIZON) node scripts/new-migration.mjs $(name)
	@echo "Run 'make dev' (or 'make up') to apply it."
hiro-db: ## Open a SQL shell on HIRO's database (try: SELECT * FROM run_results;)
	$(COMPOSE) exec hiro-db psql -U hiro -d hiro
hippo-db: ## Open a SQL shell on HIPPO's database (try: SELECT * FROM run_results;)
	$(COMPOSE) exec hippo-db psql -U hippo -d hippo
hare-db: ## Open a SQL shell on HARE's database (try: SELECT * FROM run_results;)
	$(COMPOSE) exec hare-db psql -U hare -d hare
studio: env ## Browse Horizon's database in Prisma Studio (http://localhost:5555)
	$(DEV) run --rm --no-deps -p 5555:5555 horizon node_modules/.bin/prisma studio --port 5555 --browser none

## Build images
images: env ## Build the production images (HIRO's, HIPPO's, HARE's and the mail handler's from their own projects)
	$(COMPOSE) build
