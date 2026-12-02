# Horizon: Docker and Kubernetes commands (no npm needed).
#
#   make up            build and start everything with Docker Compose
#   make k8s-deploy    build the images and deploy to the current Kubernetes context
#   make help          all commands

COMPOSE   := docker compose -f docker/docker-compose.yml --env-file docker/.env
OVERLAY   ?= k8s/overlays/local
NAMESPACE := horizon
IMAGES    := horizon-dashboard horizon-dashboard-migrate horizon-hiro horizon-hippo horizon-horse horizon-mailhandler
SECRET_KEYS := AUTH_SECRET SEED_ADMIN_PASSWORD DEMO_CONTROL_TOKEN INBOX_TOKEN SESSION_SECRET \
               HIRO_API_KEY HIPPO_API_KEY HORSE_API_KEY MAIL_API_KEY APP_USERS ANTHROPIC_API_KEY

.PHONY: help up down logs ps reset images k8s-images k8s-secrets k8s-deploy k8s-status k8s-delete k8s-render

help: ## Show the commands
	@grep -E '^[a-z0-9-]+:.*## ' $(MAKEFILE_LIST) | awk 'BEGIN {FS = ":.*## "}; {printf "  make %-13s %s\n", $$1, $$2}'

# ---- Docker Compose (one machine) ----
up: ## Build and start Horizon, the AI apps and the mail handler (creates docker/.env the first time)
	@bash scripts/docker.sh up
down: ## Stop everything (data is kept)
	@bash scripts/docker.sh down
logs: ## Follow the logs of all containers
	@bash scripts/docker.sh logs
ps: ## Show the containers and their health
	@bash scripts/docker.sh ps
reset: ## Stop everything and DELETE all data (asks first)
	@bash scripts/docker.sh reset

images: ## Build all six images
	@bash scripts/docker.sh setup
	$(COMPOSE) build

# ---- Kubernetes ----
k8s-images: images ## Build the images and tag them :local for a local cluster
	@for i in $(IMAGES); do docker tag $$i:latest $$i:local; done
	@echo "Tagged: $(IMAGES:%=%:local)"
	@echo "kind: load them with: for i in $(IMAGES); do kind load docker-image \$$i:local; done"

k8s-secrets: ## Write $(OVERLAY)/secrets.env from docker/.env (not in git)
	@bash scripts/docker.sh setup
	@: > $(OVERLAY)/secrets.env
	@for k in $(SECRET_KEYS); do grep -E "^$$k=" docker/.env >> $(OVERLAY)/secrets.env || echo "$$k=" >> $(OVERLAY)/secrets.env; done
	@echo "Wrote $(OVERLAY)/secrets.env"

k8s-deploy: k8s-images k8s-secrets ## Build, then deploy the overlay to the current kubectl context
	kubectl apply -k $(OVERLAY)
	kubectl -n $(NAMESPACE) rollout status deployment --timeout=180s
	@echo "Open http://horizon.localtest.me (needs an ingress controller, e.g. ingress-nginx)"

k8s-status: ## Pods, services and ingress in the horizon namespace
	kubectl -n $(NAMESPACE) get pods,svc,ingress,pvc

k8s-delete: ## Remove everything (also the volumes, i.e. all data)
	kubectl delete -k $(OVERLAY)

k8s-render: ## Print the final manifests without applying them
	@kubectl kustomize $(OVERLAY)
