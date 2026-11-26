# Daily driver: `make setup` once, `make launch` every day after that.
SHELL := /bin/bash
.DEFAULT_GOAL := help

.PHONY: help setup doctor prepare launch build smoke check clean

help: ## Show the available targets
	@grep -hE '^[a-z-]+:.*?## ' $(MAKEFILE_LIST) | awk -F':.*?## ' '{printf "  \033[1m%-10s\033[0m %s\n", $$1, $$2}'

setup: ## First-time setup: dependencies, Chromium, runtime resources (no sudo)
	pnpm install
	pnpm run browsers:install
	pnpm run runtime:prepare

doctor: ## Check the toolchain and the prepared runtime resources
	@node scripts/doctor.mjs

prepare: ## Build the worker bundle and stage everything Tauri needs (idempotent)
	@node scripts/prepare-runtime.mjs

launch: ## Prepare, then start the desktop app in dev mode
	@pnpm run dev

build: ## Prepare, then produce a production Tauri bundle
	@pnpm run build

smoke: ## Checkpoint smoke test (local fixture by default; pass URL=… for a real site)
	@pnpm run test:smoke -- $(URL)

check: ## Lint, typecheck, dependency direction
	@pnpm run lint
	@pnpm run typecheck
	@pnpm run deps:check

clean: ## Remove generated runtime resources (they are rebuilt by `make prepare`)
	@rm -rf apps/desktop/src-tauri/resources apps/worker/dist
	@echo "removed apps/desktop/src-tauri/resources and apps/worker/dist"
