# Horizon: every command, in one place. Everything runs in Docker:
# you need Docker Desktop and make, nothing else (no Node, npm, Python or uv).
#
#   make up        start everything (production images)
#   make dev       start everything for development (code changes reload)
#   make test      run all tests
#   make help      all commands

COMPOSE     := docker compose -f deploy/docker/docker-compose.yml --env-file deploy/docker/.env
DEV         := docker compose -f deploy/docker/docker-compose.yml -f deploy/docker/docker-compose.dev.yml --env-file deploy/docker/.env
# A one-off container from the development image, with your source mounted
RUN_HORIZON := $(DEV) run --rm --no-deps horizon

.DEFAULT_GOAL := help
.PHONY: help up dev down logs ps reset shell \
        test test-horizon typecheck migration studio db db-ready clean-old-dbs hiro-db hippo-db hare-db horse-db env images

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
	@test -n "$(s)" || { echo "Which container? make shell s=horizon|hiro-runs|hippo-runs|hare-runs|horse-runs|mailhandler"; exit 1; }
	$(DEV) exec $(s) sh

## Develop (in Docker)
env:
	@bash deploy/docker/stack.sh setup
test: test-horizon ## Run Horizon's tests (each AI app and the mail handler: in its own project)
test-horizon: db-ready ## Run Horizon's tests (in the database's throwaway schema horizon_test)
	$(RUN_HORIZON) node_modules/.bin/vitest run
typecheck: env ## Type-check Horizon
	$(RUN_HORIZON) node_modules/.bin/tsc --noEmit
migration: db-ready ## Create a database migration after changing dashboard/prisma/schema.prisma: make migration name=add_x
	@test -n "$(name)" || { echo "Give it a name: make migration name=add_priority"; exit 1; }
	@# The SQL from the existing migrations to the schema (works without an interactive
	@# terminal); make up / make dev apply it (horizon-migrate runs prisma migrate deploy).
	$(RUN_HORIZON) node scripts/new-migration.mjs $(name)
	@echo "Run 'make dev' (or 'make up') to apply it."
db: ## Open a SQL shell on the database as the admin: every schema (try: \dn, then \dt hiro.*)
	$(COMPOSE) exec postgres psql -U postgres -d horizon
hiro-db: ## Open a SQL shell as HIRO's login, in its schema (try: SELECT * FROM run_results;)
	$(COMPOSE) exec postgres psql -U hiro -d horizon
hippo-db: ## Open a SQL shell as HIPPO's login, in its schema (try: SELECT * FROM run_results;)
	$(COMPOSE) exec postgres psql -U hippo -d horizon
hare-db: ## Open a SQL shell as HARE's login, in its schema (try: SELECT * FROM run_results;)
	$(COMPOSE) exec postgres psql -U hare -d horizon
horse-db: ## Open a SQL shell as HORSE's login, in its schema (try: SELECT * FROM run_results;)
	$(COMPOSE) exec postgres psql -U horse -d horizon
db-ready: env
	@$(DEV) up -d --wait postgres
	@$(DEV) run --rm --no-deps postgres-init
clean-old-dbs: ## Delete the apps' old separate databases, after their data moved into the one database
	@read -r -p "This DELETES the old volumes horizon_{hiro,hippo,hare,horse}-db-data (their data is in the one database now; backups in deploy/docker/backups). Continue? [y/N] " a; \
	  [ "$$a" = "y" ] || [ "$$a" = "Y" ] || { echo "Cancelled."; exit 0; }; \
	  docker volume rm horizon_hiro-db-data horizon_hippo-db-data horizon_hare-db-data horizon_horse-db-data 2>/dev/null; echo "Removed."
studio: env ## Browse Horizon's database in Prisma Studio (http://localhost:5555)
	$(DEV) run --rm --no-deps -p 5555:5555 horizon node_modules/.bin/prisma studio --port 5555 --browser none

## Build images
images: env ## Build the production images (Horizon's, and each AI app's and the mail handler's from its own project)
	$(COMPOSE) build
