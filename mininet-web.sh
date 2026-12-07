#!/usr/bin/env bash
#
# Sobe e derruba o Mininet-WEB: o agente root no host e os containers (API + front-end).
#
#   ./mininet-web.sh up       verificações, agente root e `docker compose up`
#   ./mininet-web.sh down     derruba os containers e para o agente (e a rede Mininet, se houver)
#   ./mininet-web.sh status   mostra o estado do agente e dos containers
#   ./mininet-web.sh logs     acompanha os logs do agente e dos containers (Ctrl+C sai)
#   ./mininet-web.sh check    só as verificações, sem subir nada
#
# Rode como seu usuário, não com sudo: o `sudo` é pedido só para o agente, que precisa de root
# para executar o Mininet. Os containers rodam com o seu UID, que é o único que o agente aceita.

set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
BACKEND_DIR="$ROOT_DIR/mininet-web-backend"
AGENT_SCRIPT="$BACKEND_DIR/scripts/mininet_agent.py"
ENV_FILE="$BACKEND_DIR/.env"
ENV_EXAMPLE="$BACKEND_DIR/.env.example"
AGENT_SOCKET="/run/mininet-web/agent.sock"
AGENT_LOG="/run/mininet-web/agent.log"
AGENT_PROTOCOL=2
API_PORT=3000
FRONT_PORT=8181
SECRET_PLACEHOLDER="replace-with-a-random-secret-at-least-32-characters"

# O compose.yaml usa estas variáveis para construir a imagem da API com o seu UID.
export MININET_WEB_UID="${MININET_WEB_UID:-$(id -u)}"
export MININET_WEB_GID="${MININET_WEB_GID:-$(id -g)}"

if [[ -t 1 ]]; then
  GREEN=$'\e[32m' YELLOW=$'\e[33m' RED=$'\e[31m' BOLD=$'\e[1m' RESET=$'\e[0m'
else
  GREEN="" YELLOW="" RED="" BOLD="" RESET=""
fi

ok()    { printf '  %s✔%s %s\n' "$GREEN" "$RESET" "$*"; }
warn()  { printf '  %s!%s %s\n' "$YELLOW" "$RESET" "$*"; }
fail()  { printf '  %s✘%s %s\n' "$RED" "$RESET" "$*"; FAILED=1; }
title() { printf '\n%s%s%s\n' "$BOLD" "$*" "$RESET"; }
die()   { printf '\n%s%s%s\n' "$RED" "$*" "$RESET" >&2; exit 1; }

compose() { docker compose --project-directory "$ROOT_DIR" -f "$ROOT_DIR/compose.yaml" "$@"; }

# ---------------------------------------------------------------- agente

# Imprime "versão pid" do agente que atende no socket, ou falha se não houver nenhum.
# Um agente antigo responde sem versão: imprime "0 0".
agent_ping() {
  python3 - "$AGENT_SOCKET" <<'PY' 2>/dev/null
import json, socket, sys
conn = socket.socket(socket.AF_UNIX, socket.SOCK_STREAM)
conn.settimeout(3)
conn.connect(sys.argv[1])
conn.sendall(b'{"type": "ping"}\n')
reply = json.loads(conn.makefile().readline())
print(reply.get("version", 0), reply.get("pid", 0))
PY
}

# PID de um agente rodando, mesmo que antigo (que não informa o PID pelo socket).
agent_pids() { pgrep -f "python3? .*scripts/mininet_agent\.py" || true; }

stop_agent() {
  local pids
  pids="$(agent_pids)"
  if [[ -z "$pids" ]]; then
    ok "nenhum agente rodando"
    return
  fi
  echo "  parando o agente (PID $(echo $pids)); a rede Mininet em execução também é encerrada..."
  # SIGTERM: o agente para a rede com net.stop() (até 20 s) antes de sair.
  sudo kill -TERM $pids
  for _ in $(seq 1 30); do
    [[ -z "$(agent_pids)" ]] && { ok "agente parado"; return; }
    sleep 1
  done
  warn "o agente não terminou em 30 s; verifique com: pgrep -af mininet_agent.py"
}

start_agent() {
  local reply version pid
  if reply="$(agent_ping)"; then
    read -r version pid <<<"$reply"
    if [[ "$version" == "$AGENT_PROTOCOL" ]]; then
      ok "agente root já está rodando (PID $pid); reutilizando"
      return
    fi
    warn "há um agente de uma versão anterior rodando; ele será reiniciado"
    stop_agent
  elif [[ -n "$(agent_pids)" ]]; then
    warn "há um processo do agente que não responde no socket; ele será reiniciado"
    stop_agent
  fi

  echo "  iniciando o agente root (o sudo pode pedir sua senha)..."
  sudo -v || die "Sem sudo não é possível iniciar o agente root."
  # --daemon: o agente vai para segundo plano e só devolve o terminal quando o socket está pronto.
  sudo python3 "$AGENT_SCRIPT" --daemon || die "O agente falhou ao iniciar. Veja $AGENT_LOG"

  if reply="$(agent_ping)"; then
    read -r version pid <<<"$reply"
    ok "agente root rodando (PID $pid, log em $AGENT_LOG)"
  else
    die "O agente subiu, mas não responde em $AGENT_SOCKET. Veja $AGENT_LOG"
  fi
}

# ---------------------------------------------------------------- verificações

check_command() {
  local command="$1" hint="$2"
  if command -v "$command" >/dev/null 2>&1; then
    ok "$command"
  else
    fail "$command não encontrado. $hint"
  fi
}

# Porta livre, ou ocupada por containers deste projeto (um `up` repetido, ou os containers
# de uma versão anterior do compose.yaml, que o `up --remove-orphans` substitui).
check_port() {
  local port="$1" owner
  if ! ss -Hltn "sport = :$port" 2>/dev/null | grep -q .; then
    ok "porta $port livre"
  elif owner="$(docker ps --filter label=com.docker.compose.project=mininet-web --filter "publish=$port" --format '{{.Names}}' 2>/dev/null | head -1)" && [[ -n "$owner" ]]; then
    ok "porta $port em uso pelo container $owner (será recriado se preciso)"
  else
    fail "porta $port ocupada por outro processo (um 'npm run dev' ou o Live Server?). Encerre-o antes. Quem usa: $(ss -Hltnp "sport = :$port" 2>/dev/null | grep -o 'users:.*' || echo 'processo de outro usuário')"
  fi
}

ensure_env() {
  if [[ ! -f "$ENV_FILE" ]]; then
    cp "$ENV_EXAMPLE" "$ENV_FILE"
    ok "criado mininet-web-backend/.env a partir do .env.example"
  fi

  local secret
  secret="$(sed -n 's/^JWT_SECRET="\{0,1\}\([^"]*\)"\{0,1\}$/\1/p' "$ENV_FILE" | tail -1)"
  if [[ -z "$secret" || "$secret" == "$SECRET_PLACEHOLDER" ]]; then
    # Um segredo aleatório por instalação: o do exemplo é público, está no Git.
    local generated
    generated="$(python3 -c 'import secrets; print(secrets.token_urlsafe(48))')"
    if grep -q '^JWT_SECRET=' "$ENV_FILE"; then
      sed -i "s|^JWT_SECRET=.*|JWT_SECRET=\"$generated\"|" "$ENV_FILE"
    else
      printf 'JWT_SECRET="%s"\n' "$generated" >>"$ENV_FILE"
    fi
    ok "JWT_SECRET aleatório gerado no .env"
  elif (( ${#secret} < 32 )); then
    fail "JWT_SECRET no .env tem menos de 32 caracteres"
  else
    ok ".env com JWT_SECRET configurado"
  fi
}

run_checks() {
  FAILED=0

  title "Sistema"
  if [[ "$(uname -s)" == "Linux" ]]; then ok "Linux"; else fail "o Mininet só roda em Linux"; fi
  if (( EUID == 0 )); then
    fail "rode como seu usuário, sem sudo: o agente aceita só o usuário que o iniciou"
  else
    ok "usuário $(id -un) (UID $MININET_WEB_UID)"
  fi
  check_command sudo "Instale o sudo."
  check_command python3 "Instale o Python 3."
  check_command ss "Instale o iproute2."

  title "Mininet (no host)"
  check_command mnexec "Instale o Mininet: sudo apt install mininet"
  if python3 -c "import mininet" 2>/dev/null; then ok "módulo Python mininet"; else fail "módulo Python mininet não encontrado. Instale: sudo apt install mininet"; fi
  check_command ovs-vsctl "Instale o Open vSwitch: sudo apt install openvswitch-switch"
  if pgrep -x ovs-vswitchd >/dev/null && pgrep -x ovsdb-server >/dev/null; then
    ok "Open vSwitch rodando"
  else
    fail "Open vSwitch parado. Inicie: sudo systemctl start openvswitch-switch"
  fi

  title "Docker"
  check_command docker "Instale o Docker: https://docs.docker.com/engine/install/"
  if command -v docker >/dev/null 2>&1; then
    if docker info >/dev/null 2>&1; then
      ok "daemon do Docker acessível"
    else
      fail "sem acesso ao Docker. Ele está rodando? Seu usuário está no grupo docker? (sudo usermod -aG docker $USER e entre de novo)"
    fi
    if docker compose version >/dev/null 2>&1; then
      ok "docker compose $(docker compose version --short 2>/dev/null)"
    else
      fail "plugin docker compose não encontrado. Instale: sudo apt install docker-compose-plugin"
    fi
  fi

  title "Configuração"
  [[ -f "$ROOT_DIR/compose.yaml" ]] && ok "compose.yaml" || fail "compose.yaml não encontrado em $ROOT_DIR"
  [[ -f "$AGENT_SCRIPT" ]] && ok "agente em mininet-web-backend/scripts" || fail "agente não encontrado: $AGENT_SCRIPT"
  ensure_env
  check_port "$API_PORT"
  check_port "$FRONT_PORT"

  if (( FAILED )); then
    die "Corrija os itens marcados com ✘ e rode de novo."
  fi
}

# ---------------------------------------------------------------- comandos

wait_api_healthy() {
  local container status
  container="$(compose ps -q backend)"
  for _ in $(seq 1 60); do
    status="$(docker inspect -f '{{.State.Health.Status}}' "$container" 2>/dev/null || echo missing)"
    case "$status" in
      healthy) ok "backend saudável"; return 0 ;;
      unhealthy|missing) break ;;
    esac
    sleep 2
  done
  fail "o backend não ficou saudável (estado: $status). Últimas linhas do log:"
  compose logs --tail 30 backend
  return 1
}

cmd_up() {
  run_checks

  title "Agente root (host)"
  start_agent

  title "Containers"
  # --remove-orphans: tira containers de serviços que não existem mais no compose.yaml.
  compose up -d --build --remove-orphans
  FAILED=0
  wait_api_healthy || die "Falha ao subir a API."

  title "Pronto"
  echo "  Aplicação:  http://127.0.0.1:$FRONT_PORT"
  echo "  API:        http://127.0.0.1:$API_PORT/api  (docs em /api/docs)"
  echo "  Logs:       $0 logs"
  echo "  Parar:      $0 down"
}

cmd_down() {
  title "Containers"
  compose down --remove-orphans
  title "Agente root (host)"
  stop_agent
}

cmd_status() {
  title "Agente root (host)"
  local reply version pid
  if reply="$(agent_ping)"; then
    read -r version pid <<<"$reply"
    if [[ "$version" == "$AGENT_PROTOCOL" ]]; then
      ok "rodando (PID $pid, protocolo $version)"
    else
      warn "rodando, mas é de uma versão anterior: rode '$0 up' para reiniciá-lo"
    fi
  else
    warn "parado"
  fi
  title "Containers"
  compose ps
}

cmd_logs() {
  # O log do agente fica num diretório 0700 do seu usuário: dá para ler sem sudo.
  if [[ -r "$AGENT_LOG" ]]; then
    tail -n 20 -F "$AGENT_LOG" 2>/dev/null | sed -u 's/^/[agente] /' &
    trap 'kill $! 2>/dev/null' EXIT
  fi
  compose logs -f --tail 20
}

case "${1:-up}" in
  up)     cmd_up ;;
  down)   cmd_down ;;
  status) cmd_status ;;
  logs)   cmd_logs ;;
  check)  run_checks; printf '\n%sTudo certo para subir.%s\n' "$GREEN" "$RESET" ;;
  -h|--help|help) sed -n '2,13p' "$0" | sed 's/^# \{0,1\}//' ;;
  *) die "Comando desconhecido: $1 (use up, down, status, logs ou check)" ;;
esac
