#!/usr/bin/env python3
"""Agente root do Mininet-WEB.

Uso normal: `npm run dev` já inicia o agente em segundo plano (modo --daemon) antes do backend,
e o agente termina sozinho quando o `npm run dev` termina.
Uso manual, em primeiro plano:  npm run agent   (= sudo python3 scripts/mininet_agent.py)

O backend roda sem privilégios e pede ao agente, por um socket Unix, o que exige root:
  - executar o topo.py gerado (e parar a rede quando a conexão fecha);
  - abrir o shell de um nó da rede em execução (via pty_bridge.py).

Só o usuário que chamou o sudo (SUDO_UID) e o root conseguem usar o socket:
o diretório é 0700, o socket 0600, e cada conexão é conferida por SO_PEERCRED.

Protocolo: a conexão começa com uma linha JSON.
  {"type": "ping"}                      -> {"ok": true, "version": N, "pid": N}
  {"type": "run", "source": "<conteúdo do topo.py>"}
      -> linhas {"event": "output", "data": "..."} e, no fim, {"event": "exit", "code": N}
         ou {"event": "error", "message": "..."}. Fechar a escrita da conexão para a rede.
  {"type": "terminal", "pid": N, "name": "host_1"}
      -> {"ok": true} e, depois disso, o fluxo cru do pty_bridge.py (quadros na entrada,
         bytes do terminal na saída), ou {"ok": false, "message": "..."}.
  {"type": "pingall", "pings": [{"pid": N, "address": "10.0.1.10"}, ...]}
      -> {"ok": true, "results": [true, false, ...]} (um ping de dentro do nó N para o endereço),
         ou {"ok": false, "message": "..."}.
"""
import argparse
import ipaddress
import json
import os
import re
import signal
import socket
import socketserver
import struct
import subprocess
import sys
import threading
import time
from concurrent.futures import ThreadPoolExecutor

SOCKET_PATH = os.environ.get("MININET_WEB_AGENT_SOCKET", "/run/mininet-web/agent.sock")
RUN_DIR = os.path.dirname(SOCKET_PATH)
LOG_PATH = os.path.join(RUN_DIR, "agent.log")
# O backend manda o conteúdo do topo.py (e não um caminho): assim ele pode rodar num container,
# onde os caminhos não existem no host. O agente grava o script aqui, num diretório só do root.
SCRIPT_DIR = os.path.join(RUN_DIR, "scripts")
MAX_HEADER_BYTES = 4 * 1024 * 1024
# Sobe quando o protocolo muda (2: o "run" recebe o conteúdo do script). O mininet-web.sh
# usa para detectar um agente antigo ainda rodando.
PROTOCOL_VERSION = 2
SCRIPTS_DIR = os.path.dirname(os.path.abspath(__file__))
BRIDGE = os.path.join(SCRIPTS_DIR, "pty_bridge.py")
READY_MARKER = "MININET_WEB_READY"
STOP_GRACE_SECONDS = 20
NODE_NAME = re.compile(r"[A-Za-z_][A-Za-z0-9_]*")
MAX_PINGS = 4000
PING_WORKERS = 32

allowed_uid = 0
state_lock = threading.Lock()
current_run = None          # {"proc": Popen, "pids": set[int]}
bridges = set()             # Popen dos terminais abertos


def log(message):
    print(f"{time.strftime('%H:%M:%S')} {message}", flush=True)


def send_json(conn, lock, payload):
    with lock:
        conn.sendall((json.dumps(payload) + "\n").encode())


def read_header(conn):
    # Lê até o \n sem consumir nada além dele: o que vem depois pertence ao fluxo do terminal.
    # MSG_PEEK espia o que chegou; o recv seguinte tira só até o fim da linha.
    data = b""
    while True:
        chunk = conn.recv(65536, socket.MSG_PEEK)
        if not chunk:
            return None
        newline = chunk.find(b"\n")
        data += conn.recv(newline + 1 if newline >= 0 else len(chunk))
        if newline >= 0:
            break
        if len(data) > MAX_HEADER_BYTES:
            return None
    try:
        header = json.loads(data)
    except ValueError:
        return None
    return header if isinstance(header, dict) else None


def close_bridges():
    with state_lock:
        running = list(bridges)
    for proc in running:
        if proc.poll() is None:
            proc.terminate()


def stop_run(run):
    """Fecha o stdin do topo.py (modo --managed encerra a rede); SIGTERM/SIGKILL se demorar."""
    proc = run["proc"]
    try:
        proc.stdin.close()
    except OSError:
        pass
    for action, wait in ((None, STOP_GRACE_SECONDS), (proc.terminate, 10), (proc.kill, 5)):
        if action:
            log("o Mininet não terminou a tempo; enviando sinal")
            action()
        try:
            proc.wait(timeout=wait)
            return
        except subprocess.TimeoutExpired:
            continue


def write_script(source):
    """Grava o topo.py recebido num diretório do root (0700) e devolve o caminho."""
    os.makedirs(SCRIPT_DIR, mode=0o700, exist_ok=True)
    os.chown(SCRIPT_DIR, 0, 0)
    os.chmod(SCRIPT_DIR, 0o700)
    path = os.path.join(SCRIPT_DIR, "topo.py")
    descriptor = os.open(path, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600)
    with os.fdopen(descriptor, "w", encoding="utf-8") as target:
        target.write(source)
    return path


def handle_run(conn, header):
    global current_run
    send_lock = threading.Lock()
    source = header.get("source")
    if not isinstance(source, str) or not source.strip():
        send_json(conn, send_lock, {"event": "error", "message": "Script de topologia inválido. Reinicie o agente se ele for de uma versão anterior."})
        return
    script = write_script(source)

    with state_lock:
        if current_run is not None:
            send_json(conn, send_lock, {"event": "error", "message": "O agente já está rodando uma rede."})
            return
        proc = subprocess.Popen(
            [sys.executable, script, "--managed"],
            cwd=os.path.dirname(script),
            stdin=subprocess.PIPE,
            stdout=subprocess.PIPE,
            stderr=subprocess.STDOUT,
            env={**os.environ, "PYTHONUNBUFFERED": "1"},
        )
        run = {"proc": proc, "pids": set()}
        current_run = run
    log(f"iniciando {script}")

    def pump_output():
        for raw in proc.stdout:
            line = raw.decode(errors="replace")
            if line.startswith(READY_MARKER + " "):
                try:
                    run["pids"] = {int(pid) for pid in json.loads(line[len(READY_MARKER) + 1:]).values()}
                except (ValueError, AttributeError, TypeError):
                    pass
                log(f"rede provisionada ({len(run['pids'])} nós)")
            try:
                send_json(conn, send_lock, {"event": "output", "data": line})
            except OSError:
                pass

    def watch_connection():
        # O backend pede a parada fechando a conexão (ou caindo).
        while True:
            try:
                if not conn.recv(4096):
                    break
            except OSError:
                break
        if proc.poll() is None:
            log("parada solicitada")
            stop_run(run)

    output_thread = threading.Thread(target=pump_output, daemon=True)
    output_thread.start()
    threading.Thread(target=watch_connection, daemon=True).start()

    code = proc.wait()
    output_thread.join(timeout=5)
    with state_lock:
        current_run = None
    close_bridges()
    log(f"rede encerrada (código {code})")
    try:
        send_json(conn, send_lock, {"event": "exit", "code": code})
    except OSError:
        pass


def handle_terminal(conn, header):
    pid = header.get("pid")
    name = header.get("name")
    lock = threading.Lock()
    if not isinstance(pid, int) or not isinstance(name, str) or not NODE_NAME.fullmatch(name):
        send_json(conn, lock, {"ok": False, "message": "Pedido de terminal inválido."})
        return
    with state_lock:
        allowed = current_run is not None and pid in current_run["pids"]
    if not allowed:
        send_json(conn, lock, {"ok": False, "message": "Este nó não pertence à rede em execução."})
        return

    send_json(conn, lock, {"ok": True})
    proc = subprocess.Popen([sys.executable, "-I", BRIDGE, str(pid), name], stdin=conn.fileno(), stdout=conn.fileno())
    with state_lock:
        bridges.add(proc)
    log(f"terminal aberto: {name}")
    proc.wait()
    with state_lock:
        bridges.discard(proc)
    log(f"terminal fechado: {name}")


def ping_from(pid, address):
    """Ping de dentro do namespace do nó. Dois pacotes: o primeiro pode se perder na resolução ARP."""
    try:
        result = subprocess.run(
            ["mnexec", "-a", str(pid), "ping", "-n", "-q", "-c", "2", "-i", "0.2", "-W", "1", address],
            stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, timeout=10, check=False,
        )
    except subprocess.TimeoutExpired:
        return False
    return result.returncode == 0


def handle_pingall(conn, header):
    lock = threading.Lock()
    pings = header.get("pings")
    if not isinstance(pings, list) or not 0 < len(pings) <= MAX_PINGS:
        send_json(conn, lock, {"ok": False, "message": "Pedido de pingall inválido."})
        return
    with state_lock:
        allowed = set(current_run["pids"]) if current_run else set()
    jobs = []
    for item in pings:
        pid = item.get("pid") if isinstance(item, dict) else None
        address = item.get("address") if isinstance(item, dict) else None
        try:
            # Só IPv4 literal: o endereço vai como argumento do ping, rodando como root.
            address = str(ipaddress.IPv4Address(address))
        except (ValueError, TypeError):
            address = None
        if not isinstance(pid, int) or pid not in allowed or address is None:
            send_json(conn, lock, {"ok": False, "message": "O pingall referencia um nó fora da rede em execução."})
            return
        jobs.append((pid, address))

    log(f"pingall: {len(jobs)} pings")
    with ThreadPoolExecutor(max_workers=PING_WORKERS) as pool:
        results = list(pool.map(lambda job: ping_from(*job), jobs))
    send_json(conn, lock, {"ok": True, "results": results})


class Handler(socketserver.BaseRequestHandler):
    def handle(self):
        conn = self.request
        _pid, uid, _gid = struct.unpack("3i", conn.getsockopt(socket.SOL_SOCKET, socket.SO_PEERCRED, 12))
        if uid not in (0, allowed_uid):
            log(f"conexão recusada do uid {uid}")
            return
        header = read_header(conn)
        if header is None:
            return
        kind = header.get("type")
        try:
            if kind == "ping":
                send_json(conn, threading.Lock(), {"ok": True, "version": PROTOCOL_VERSION, "pid": os.getpid()})
            elif kind == "run":
                handle_run(conn, header)
            elif kind == "terminal":
                handle_terminal(conn, header)
            elif kind == "pingall":
                handle_pingall(conn, header)
        except (BrokenPipeError, ConnectionResetError):
            pass


class Server(socketserver.ThreadingMixIn, socketserver.UnixStreamServer):
    daemon_threads = True


def agent_is_running():
    """True se já há um agente atendendo no socket; remove o socket se ele estiver órfão."""
    if not os.path.exists(SOCKET_PATH):
        return False
    probe = socket.socket(socket.AF_UNIX, socket.SOCK_STREAM)
    try:
        probe.connect(SOCKET_PATH)
        return True
    except OSError:
        os.unlink(SOCKET_PATH)
        return False
    finally:
        probe.close()


def prepare_directory():
    directory = os.path.dirname(SOCKET_PATH)
    os.makedirs(directory, mode=0o700, exist_ok=True)
    os.chown(directory, allowed_uid, -1)
    os.chmod(directory, 0o700)


def daemonize():
    """Vai para segundo plano numa sessão própria, sem terminal.

    O processo original só sai depois que o filho avisar (por um pipe) que o socket está pronto;
    assim o sudo termina, devolve o terminal intacto, e quem chamou sabe que o agente já atende.
    Devolve o descritor para o aviso.
    """
    read_end, write_end = os.pipe()
    if os.fork() > 0:
        os.close(write_end)
        message = os.read(read_end, 4096).decode(errors="replace")
        if message.startswith("ok"):
            os._exit(0)
        sys.stderr.write(message or "O agente falhou ao iniciar; veja " + LOG_PATH + "\n")
        os._exit(1)

    os.close(read_end)
    os.setsid()
    # Handler vazio, não SIG_IGN: um sinal ignorado seria herdado pelos shells dos nós via exec.
    signal.signal(signal.SIGHUP, lambda *_: None)
    log_fd = os.open(LOG_PATH, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600)
    os.chown(LOG_PATH, allowed_uid, -1)
    null_fd = os.open(os.devnull, os.O_RDONLY)
    os.dup2(null_fd, 0)
    os.dup2(log_fd, 1)
    os.dup2(log_fd, 2)
    os.close(null_fd)
    os.close(log_fd)
    return write_end


def process_start_time(pid):
    try:
        with open(f"/proc/{pid}/stat") as stat:
            return stat.read().rsplit(")", 1)[1].split()[19]
    except (OSError, IndexError):
        return None


def watch_owner(pid):
    """Encerra o agente quando o processo dono (o `npm run dev`) termina."""
    started = process_start_time(pid)
    while True:
        time.sleep(1)
        if process_start_time(pid) != started:
            log("o processo que iniciou o agente terminou; encerrando")
            os.kill(os.getpid(), signal.SIGTERM)
            return


def raise_interrupt(*_):
    raise KeyboardInterrupt()


def main():
    global allowed_uid
    parser = argparse.ArgumentParser(description="Agente root do Mininet-WEB")
    parser.add_argument("--daemon", action="store_true", help="rodar em segundo plano (log em agent.log)")
    parser.add_argument("--owner-pid", type=int, help="encerrar quando este processo terminar")
    parser.add_argument("--allow-uid", type=int,
                        help="uid que pode usar o socket (padrão: quem chamou o sudo). Use ao rodar pelo systemd")
    args = parser.parse_args()

    if os.geteuid() != 0:
        sys.exit("O agente precisa de root: rode 'npm run dev' ou 'npm run agent'.")
    allowed_uid = args.allow_uid if args.allow_uid is not None else int(os.environ.get("SUDO_UID", "0"))

    prepare_directory()
    if agent_is_running():
        if args.daemon:
            print(f"Agente Mininet-WEB já está rodando em {SOCKET_PATH}; reutilizando.")
            return
        sys.exit("Já existe um agente Mininet-WEB rodando.")

    ready_fd = daemonize() if args.daemon else None
    try:
        previous_umask = os.umask(0o177)
        server = Server(SOCKET_PATH, Handler)
        os.umask(previous_umask)
        os.chown(SOCKET_PATH, allowed_uid, -1)
    except OSError as error:
        if ready_fd is not None:
            os.write(ready_fd, f"Falha ao criar {SOCKET_PATH}: {error}\n".encode())
        raise

    signal.signal(signal.SIGTERM, raise_interrupt)
    if not args.daemon:
        signal.signal(signal.SIGHUP, raise_interrupt)
    if args.owner_pid:
        threading.Thread(target=watch_owner, args=(args.owner_pid,), daemon=True).start()
    log(f"agente pronto em {SOCKET_PATH} (uid permitido: {allowed_uid})" + ("" if args.daemon else ". Ctrl+C para sair."))
    if ready_fd is not None:
        os.write(ready_fd, b"ok")
        os.close(ready_fd)
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        for stop_signal in (signal.SIGINT, signal.SIGTERM, signal.SIGHUP):
            signal.signal(stop_signal, signal.SIG_IGN)
        log("encerrando: parando a rede e os terminais...")
        with state_lock:
            run = current_run
        if run is not None:
            stop_run(run)
        close_bridges()
        server.server_close()
        try:
            os.unlink(SOCKET_PATH)
        except FileNotFoundError:
            pass
        log("agente encerrado.")


if __name__ == "__main__":
    main()
