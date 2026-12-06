#!/usr/bin/env python3
"""Abre um shell interativo no namespace de um nó Mininet, dentro de um PTY.

Uso: sudo python3 pty_bridge.py <PID do nó> <nome do nó>

A saída do terminal vai crua para stdout. A entrada chega por stdin em quadros
binários: 1 byte de tipo + 4 bytes de tamanho (big-endian) + conteúdo.
  tipo 0: bytes digitados pelo usuário
  tipo 1: redimensionamento, 2 inteiros de 16 bits (linhas, colunas)
O sudo fecha descritores acima de 2, por isso o redimensionamento viaja junto
com os dados em vez de usar um canal separado.
"""
import errno
import fcntl
import os
import pty
import re
import select
import signal
import struct
import sys
import termios
import time

DATA = 0
RESIZE = 1
MAX_FRAME = 1024 * 1024


def write_all(fd, data):
    while data:
        written = os.write(fd, data)
        data = data[written:]


def stop_shell(child):
    try:
        os.killpg(child, signal.SIGHUP)
    except ProcessLookupError:
        return
    deadline = time.monotonic() + 1.5
    while time.monotonic() < deadline:
        try:
            done, _ = os.waitpid(child, os.WNOHANG)
        except ChildProcessError:
            return
        if done:
            return
        time.sleep(0.05)
    try:
        os.killpg(child, signal.SIGKILL)
        os.waitpid(child, 0)
    except (ProcessLookupError, ChildProcessError):
        pass


def main():
    if len(sys.argv) != 3 or not sys.argv[1].isdigit() or not re.fullmatch(r"[A-Za-z_][A-Za-z0-9_]*", sys.argv[2]):
        sys.exit("uso: pty_bridge.py <pid> <nome>")
    node_pid = int(sys.argv[1])
    name = sys.argv[2]
    os.kill(node_pid, 0)  # falha se o nó não existe mais

    child, master = pty.fork()
    if child == 0:
        env = {
            "TERM": "xterm-256color",
            "HOME": "/root",
            "PATH": "/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin",
            "PS1": f"root@{name}:\\w# ",
        }
        try:
            os.execvpe("mnexec", ["mnexec", "-a", str(node_pid), "bash", "--norc", "--noprofile", "-i"], env)
        finally:
            os._exit(127)

    signal.signal(signal.SIGTERM, lambda *_: sys.exit(0))
    signal.signal(signal.SIGHUP, lambda *_: sys.exit(0))
    pending = b""
    try:
        while True:
            readable, _, _ = select.select([0, master], [], [])
            if master in readable:
                try:
                    output = os.read(master, 65536)
                except OSError as error:
                    if error.errno == errno.EIO:
                        break
                    raise
                if not output:
                    break
                write_all(1, output)
            if 0 in readable:
                chunk = os.read(0, 65536)
                if not chunk:
                    break
                pending += chunk
                while len(pending) >= 5:
                    kind, length = struct.unpack(">BI", pending[:5])
                    if length > MAX_FRAME:
                        sys.exit("quadro grande demais")
                    if len(pending) < 5 + length:
                        break
                    payload = pending[5:5 + length]
                    pending = pending[5 + length:]
                    if kind == DATA:
                        write_all(master, payload)
                    elif kind == RESIZE and length == 4:
                        rows, cols = struct.unpack(">HH", payload)
                        fcntl.ioctl(master, termios.TIOCSWINSZ, struct.pack("HHHH", rows, cols, 0, 0))
    finally:
        stop_shell(child)


if __name__ == "__main__":
    main()
