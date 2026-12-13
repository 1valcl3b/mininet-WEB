# Uso rápido:  make help

.DEFAULT_GOAL := help

# Variáveis configuráveis
COMPOSE         := docker compose
BACKEND_DIR     := mininet-web-backend
FRONTEND_DIR    := mininet-web-frontend
BACKEND_CTR     := mininet-web-backend
FRONTEND_CTR    := mininet-web-frontend

export MININET_WEB_UID ?= $(shell id -u)
export MININET_WEB_GID ?= $(shell id -g)

# Cores para o help
BOLD  := \033[1m
CYAN  := \033[36m
GREEN := \033[32m
RESET := \033[0m

.PHONY: help
help: ## Exibe esta mensagem de ajuda
	@printf "\n$(BOLD)Mininet-WEB$(RESET) — comandos disponíveis\n\n"
	@printf "  $(CYAN)%-28s$(RESET) %s\n" "Alvo" "Descrição"
	@printf "  %s\n" "$(shell printf '%0.s-' {1..58})"
	@awk 'BEGIN { FS = ":.*##" } \
	     /^##@/ { printf "\n  $(BOLD)%s$(RESET)\n", substr($$0, 5) } \
	     /^[a-zA-Z0-9_-]+:.*?##/ { printf "  $(CYAN)%-28s$(RESET) %s\n", $$1, $$2 }' \
	     $(MAKEFILE_LIST)
	@printf "\n"

# Ciclo de vida do docker
.PHONY: up
up: ## Sobe todos os serviços em background
	$(COMPOSE) up -d

.PHONY: up-build
up-build: ## Reconstrói as imagens e sobe os serviços
	$(COMPOSE) up -d --build

.PHONY: build
build: ## Constrói (ou reconstrói) as imagens sem subir
	$(COMPOSE) build

.PHONY: build-no-cache
build-no-cache: ## Constrói as imagens sem cache
	$(COMPOSE) build --no-cache

.PHONY: down
down: ## Para e remove os containers (volumes preservados)
	$(COMPOSE) down

.PHONY: down-volumes
down-volumes: ## Para e remove containers E volumes (apaga o banco!)
	@printf "$(BOLD)Atenção: isto apaga o volume do banco de dados. Continuar? [s/N] $(RESET)" && \
	read ans && [ "$${ans:-N}" = "s" ] && $(COMPOSE) down -v || echo "Cancelado."

.PHONY: restart
restart: ## Reinicia todos os serviços
	$(COMPOSE) restart

.PHONY: restart-backend
restart-backend: ## Reinicia apenas o backend
	$(COMPOSE) restart $(BACKEND_CTR)

.PHONY: restart-frontend
restart-frontend: ## Reinicia apenas o frontend
	$(COMPOSE) restart $(FRONTEND_CTR)

.PHONY: stop
stop: ## Para os containers sem removê-los
	$(COMPOSE) stop

.PHONY: start
start: ## Inicia containers já existentes (sem recriar)
	$(COMPOSE) start

.PHONY: ps
ps: ## Lista os containers e seus status
	$(COMPOSE) ps

#@ Docker — logs e inspeção

.PHONY: logs
logs: ## Exibe os logs de todos os serviços (follow)
	$(COMPOSE) logs -f

.PHONY: logs-backend
logs-backend: ## Exibe os logs do backend (follow)
	$(COMPOSE) logs -f $(BACKEND_CTR)

.PHONY: logs-frontend
logs-frontend: ## Exibe os logs do frontend (follow)
	$(COMPOSE) logs -f $(FRONTEND_CTR)

.PHONY: shell-backend
shell-backend: ## Abre um shell interativo no container do backend
	$(COMPOSE) exec $(BACKEND_CTR) sh

.PHONY: shell-frontend
shell-frontend: ## Abre um shell interativo no container do frontend
	$(COMPOSE) exec $(FRONTEND_CTR) sh

#@ Banco de dados (via container backend) 
# possívelmente será removido, mas tá ae, de qualquer forma 

.PHONY: db-migrate
db-migrate: ## Aplica as migrations no banco de produção
	$(COMPOSE) exec $(BACKEND_CTR) npm run db:deploy

.PHONY: db-seed
db-seed: ## Popula o banco com dados iniciais (seed)
	$(COMPOSE) exec $(BACKEND_CTR) npm run db:seed

.PHONY: db-reset
db-reset: ## Reseta o banco (apaga tudo e reaplica migrations)
	@printf "$(BOLD)Atenção: isto apaga todos os dados do banco. Continuar? [s/N] $(RESET)" && \
	read ans && [ "$${ans:-N}" = "s" ] && \
	$(COMPOSE) exec $(BACKEND_CTR) npm run db:reset || echo "Cancelado."

.PHONY: db-studio
db-studio: ## Abre o Prisma Studio no container (porta 5555)
	$(COMPOSE) exec $(BACKEND_CTR) npm run db:studio

##@ Desenvolvimento local, com dependências diretas na máquina do usuário.

.PHONY: install
install: ## Instala as dependências do backend
	cd $(BACKEND_DIR) && npm install

.PHONY: dev
dev: ## Sobe o agente root + backend em modo watch (desenvolvimento)
	cd $(BACKEND_DIR) && npm run dev

.PHONY: dev-api
dev-api: ## Sobe apenas o backend em modo watch (sem agente)
	cd $(BACKEND_DIR) && npm run dev:api

.PHONY: agent
agent: ## Inicia o agente root Mininet manualmente (requer sudo)
	cd $(BACKEND_DIR) && npm run agent

.PHONY: typecheck
typecheck: ## Roda o type-check TypeScript sem compilar
	cd $(BACKEND_DIR) && npm run typecheck

.PHONY: test
test: ## Executa a suíte de testes
	cd $(BACKEND_DIR) && npm test

.PHONY: test-coverage
test-coverage: ## Executa os testes com relatório de cobertura
	cd $(BACKEND_DIR) && npm run test:coverage

##@ Utilitários
.PHONY: prune
prune: ## Remove imagens e containers parados do projeto (docker system prune seguro)
	docker image prune -f --filter "label=com.docker.compose.project=mininet-web"

.PHONY: status
status: ## Mostra status resumido: containers, imagens e volumes do projeto
	@printf "\n$(BOLD)Containers$(RESET)\n" && $(COMPOSE) ps
	@printf "\n$(BOLD)Imagens$(RESET)\n" && \
	    docker images --filter "label=com.docker.compose.project=mininet-web" \
	                  --format "table {{.Repository}}\t{{.Tag}}\t{{.Size}}\t{{.CreatedSince}}"
	@printf "\n$(BOLD)Volumes$(RESET)\n" && \
	    docker volume ls --filter "label=com.docker.compose.project=mininet-web"
	@printf "\n"

.PHONY: env-check
env-check: ## Verifica se o arquivo .env do backend existe
	@test -f $(BACKEND_DIR)/.env \
	    && printf "$(GREEN)✔$(RESET)  $(BACKEND_DIR)/.env encontrado\n" \
	    || printf "$(BOLD)✗  $(BACKEND_DIR)/.env não encontrado — copie de .env.example$(RESET)\n"

.PHONY: env-setup
env-setup: ## Cria $(BACKEND_DIR)/.env a partir do .env.example (se ainda não existir)
	@test -f $(BACKEND_DIR)/.env \
	    && echo "$(BACKEND_DIR)/.env já existe, nada feito." \
	    || (cp $(BACKEND_DIR)/.env.example $(BACKEND_DIR)/.env && \
	        printf "$(GREEN)✔$(RESET)  $(BACKEND_DIR)/.env criado — edite-o antes de subir.\n")
