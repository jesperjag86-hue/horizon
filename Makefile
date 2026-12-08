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
RUN_PYTHON  := $(DEV) run --rm --no-deps hippo
PY_PACKAGES := shared hippo horse hare mailhandler

OVERLAY   ?= deploy/k8s/overlays/local
NAMESPACE := horizon
IMAGES    := horizon-dashboard horizon-dashboard-migrate horizon-hiro horizon-hiro-web horizon-hippo horizon-horse horizon-hare horizon-mailhandler
SECRET_KEYS := AUTH_SECRET SEED_ADMIN_PASSWORD DEMO_CONTROL_TOKEN INBOX_TOKEN SESSION_SECRET \
               HIRO_API_KEY HIPPO_API_KEY HORSE_API_KEY HARE_API_KEY MAIL_API_KEY APP_USERS ANTHROPIC_API_KEY \
               LLAMA_CLOUD_API_KEY LLAMA_CLOUD_BASE_URL GEMINI_API_KEY

.DEFAULT_GOAL := help
.PHONY: help up dev down logs ps reset shell \
        test test-horizon test-python typecheck migration studio env \
        images k8s-images k8s-secrets k8s-deploy k8s-status k8s-delete k8s-render

help: ## Show all commands
	@awk 'BEGIN {FS = ":.*## "} /^## / {printf "\n%s\n", substr($$0, 4)} /^[a-z0-9-]+:.*## / {printf "  make %-14s %s\n", $$1, $$2}' $(MAKEFILE_LIST)
	@echo

## Run
up: ## Start everything with the production images (as in Kubernetes)
	@bash deploy/docker/stack.sh up
dev: ## Start everything for development: source mounted, code changes reload
	@bash deploy/docker/stack.sh dev
down: ## Stop everything (data is kept)
	@bash deploy/docker/stack.sh down
logs: ## Follow the logs (one service: make logs s=hare)
	@bash deploy/docker/stack.sh logs $(s)
ps: ## Show the containers and their health
	@bash deploy/docker/stack.sh ps
reset: ## Stop everything and DELETE all data (asks first)
	@bash deploy/docker/stack.sh reset
shell: ## Open a shell in a running container: make shell s=horizon
	@test -n "$(s)" || { echo "Which container? make shell s=horizon|hiro-runs|hippo|horse|hare|mailhandler"; exit 1; }
	$(DEV) exec $(s) sh

## Develop (in Docker)
env:
	@bash deploy/docker/stack.sh setup
test: test-horizon test-python ## Run all tests
test-horizon: env ## Run Horizon's tests
	$(RUN_HORIZON) node_modules/.bin/vitest run
test-python: env ## Run the AI apps' and the mail handler's tests (HIRO: in the hiro project, make test)
	$(RUN_PYTHON) sh -c 'for p in $(PY_PACKAGES); do echo "== $$p"; in-package $$p pytest -q || exit 1; done'
typecheck: env ## Type-check Horizon
	$(RUN_HORIZON) node_modules/.bin/tsc --noEmit
migration: env ## Create a database migration after changing dashboard/prisma/schema.prisma: make migration name=add_x
	@test -n "$(name)" || { echo "Give it a name: make migration name=add_priority"; exit 1; }
	@# The SQL from the existing migrations to the schema (works without an interactive
	@# terminal); make up / make dev apply it (horizon-migrate runs prisma migrate deploy).
	$(RUN_HORIZON) node scripts/new-migration.mjs $(name)
	@echo "Run 'make dev' (or 'make up') to apply it."
studio: env ## Browse Horizon's database in Prisma Studio (http://localhost:5555)
	$(DEV) run --rm --no-deps -p 5555:5555 horizon node_modules/.bin/prisma studio --port 5555 --browser none

## Build images
images: env ## Build the eight production images (HIRO's two from the hiro project)
	$(COMPOSE) build

## Kubernetes
k8s-images: images ## Build the images and tag them :local for a local cluster
	@for i in $(IMAGES); do docker tag $$i:latest $$i:local; done
	@echo "Tagged: $(IMAGES:%=%:local)"
	@echo "kind: load them with: for i in $(IMAGES); do kind load docker-image \$$i:local; done"
k8s-secrets: env ## Write $(OVERLAY)/secrets.env from deploy/docker/.env (not in git)
	@: > $(OVERLAY)/secrets.env
	@for k in $(SECRET_KEYS); do grep -E "^$$k=" deploy/docker/.env >> $(OVERLAY)/secrets.env || echo "$$k=" >> $(OVERLAY)/secrets.env; done
	@echo "Wrote $(OVERLAY)/secrets.env"
k8s-deploy: k8s-images k8s-secrets ## Build, then deploy the overlay to the current kubectl context
	kubectl apply -k $(OVERLAY)
	kubectl -n $(NAMESPACE) rollout status deployment --timeout=180s
	@echo "Open http://horizon.localtest.me (needs an ingress controller, e.g. ingress-nginx)"
k8s-status: ## Pods, services and ingress in the horizon namespace
	kubectl -n $(NAMESPACE) get pods,svc,ingress,pvc
k8s-delete: ## Remove everything from the cluster (also the volumes, i.e. all data)
	kubectl delete -k $(OVERLAY)
k8s-render: ## Print the final manifests without applying them
	@kubectl kustomize $(OVERLAY)
