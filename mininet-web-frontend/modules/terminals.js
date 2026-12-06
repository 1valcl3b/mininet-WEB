import { api, API_URL } from "./api.js";

/*
 * Janela de terminais: uma aba por nó da rede em execução.
 * Cada aba é um xterm.js ligado por WebSocket a um shell dentro do namespace do nó.
 */

const TERMINAL_SOCKET_URL = `${API_URL.replace(/^http/, "ws")}/runtime/terminal`;

const dock = document.getElementById("terminal-dock");
const tabsBar = document.getElementById("terminal-tabs");
const body = document.getElementById("terminal-body");
const header = document.getElementById("terminal-header");
const minimizeButton = document.getElementById("terminal-minimize-button");
const closeButton = document.getElementById("terminal-close-button");

const sessions = new Map();
let activeNodeId = null;

function setActive(nodeId) {
    activeNodeId = nodeId;
    sessions.forEach((session, id) => {
        const active = id === nodeId;
        session.tab.classList.toggle("active", active);
        session.tab.setAttribute("aria-selected", String(active));
        session.pane.hidden = !active;
    });
    const session = sessions.get(nodeId);
    if (session) {
        requestAnimationFrame(() => {
            fitSession(session);
            session.term.focus();
        });
    }
}

function fitSession(session) {
    if (session.pane.hidden || dock.hidden || dock.classList.contains("minimized")) return;
    try {
        session.fit.fit();
    } catch {
        // O xterm ainda não tem dimensões; o próximo resize ajusta.
    }
}

function showDock() {
    dock.hidden = false;
    dock.classList.remove("minimized");
    minimizeButton.textContent = "–";
    minimizeButton.setAttribute("aria-label", "Minimizar terminais");
}

function hideDockIfEmpty() {
    if (!sessions.size) {
        dock.hidden = true;
        activeNodeId = null;
    }
}

function markEnded(session, reason) {
    if (session.ended) return;
    session.ended = true;
    session.tab.classList.add("ended");
    session.term.write(`\r\n\x1b[33m[${reason || "Terminal encerrado."}]\x1b[0m\r\n`);
}

function closeSession(nodeId) {
    const session = sessions.get(nodeId);
    if (!session) return;
    sessions.delete(nodeId);
    session.ended = true;
    if (session.socket && session.socket.readyState <= WebSocket.OPEN) session.socket.close(1000);
    session.term.dispose();
    session.tab.remove();
    session.pane.remove();
    if (activeNodeId === nodeId) {
        const [next] = sessions.keys();
        if (next) setActive(next);
    }
    hideDockIfEmpty();
}

function createTab(nodeId, label, title) {
    const tab = document.createElement("div");
    tab.className = "terminal-tab";
    tab.setAttribute("role", "tab");
    tab.title = title;

    const dot = document.createElement("span");
    dot.className = "terminal-tab-dot";
    const text = document.createElement("span");
    text.textContent = label;
    const close = document.createElement("button");
    close.type = "button";
    close.className = "terminal-tab-close";
    close.setAttribute("aria-label", `Fechar terminal ${label}`);
    close.textContent = "×";

    tab.append(dot, text, close);
    tab.addEventListener("click", () => setActive(nodeId));
    close.addEventListener("click", event => {
        event.stopPropagation();
        closeSession(nodeId);
    });
    tabsBar.appendChild(tab);
    return tab;
}

function send(session, message) {
    if (session.socket?.readyState === WebSocket.OPEN) {
        session.socket.send(JSON.stringify(message));
    }
}

/**
 * Abre (ou foca) o terminal de um nó. `label` é o nome mostrado no diagrama.
 */
export async function openTerminal(nodeId, label) {
    if (typeof window.Terminal !== "function" || !window.FitAddon) {
        throw new Error("xterm.js não foi carregado; verifique a pasta vendor/xterm.");
    }

    const existing = sessions.get(nodeId);
    if (existing && !existing.ended) {
        showDock();
        setActive(nodeId);
        return;
    }
    if (existing) closeSession(nodeId);

    const { ticket, node } = await api.terminalTicket(nodeId);
    const displayLabel = node.name === label ? label : `${label} (${node.name})`;

    showDock();
    const pane = document.createElement("div");
    pane.className = "terminal-pane";
    body.appendChild(pane);

    const term = new window.Terminal({
        cursorBlink: true,
        fontSize: 13,
        fontFamily: "'DejaVu Sans Mono', 'Ubuntu Mono', Menlo, Consolas, monospace",
        scrollback: 5000,
        theme: { background: "#161b22", foreground: "#e6edf3", cursor: "#3fb950" }
    });
    const fit = new window.FitAddon.FitAddon();
    term.loadAddon(fit);
    term.open(pane);

    const session = {
        term,
        fit,
        pane,
        tab: createTab(nodeId, displayLabel, `Shell no namespace de ${node.name}`),
        socket: null,
        ended: false
    };
    sessions.set(nodeId, session);
    setActive(nodeId);

    const socket = new WebSocket(`${TERMINAL_SOCKET_URL}?ticket=${encodeURIComponent(ticket)}`);
    socket.binaryType = "arraybuffer";
    session.socket = socket;

    socket.addEventListener("open", () => {
        fitSession(session);
        send(session, { type: "resize", rows: term.rows, cols: term.cols });
    });
    socket.addEventListener("message", event => {
        term.write(typeof event.data === "string" ? event.data : new Uint8Array(event.data));
    });
    socket.addEventListener("close", event => {
        markEnded(session, event.reason || (event.code === 1006 ? "Conexão com o backend perdida." : ""));
    });

    term.onData(data => send(session, { type: "input", data }));
    term.onResize(({ rows, cols }) => send(session, { type: "resize", rows, cols }));
}

/** Fecha todas as abas, por exemplo ao sair da conta. */
export function closeAllTerminals() {
    [...sessions.keys()].forEach(closeSession);
}

minimizeButton.addEventListener("click", () => {
    const minimized = dock.classList.toggle("minimized");
    minimizeButton.textContent = minimized ? "▢" : "–";
    minimizeButton.setAttribute("aria-label", minimized ? "Restaurar terminais" : "Minimizar terminais");
    if (!minimized && activeNodeId) setActive(activeNodeId);
});

closeButton.addEventListener("click", closeAllTerminals);

new ResizeObserver(() => {
    const session = sessions.get(activeNodeId);
    if (session) fitSession(session);
}).observe(body);

/*
 * Arrastar a janela pelo cabeçalho.
 */
header.addEventListener("mousedown", event => {
    if (event.button !== 0 || event.target.closest("button, .terminal-tab")) return;
    const rect = dock.getBoundingClientRect();
    const offsetX = event.clientX - rect.left;
    const offsetY = event.clientY - rect.top;

    const move = moveEvent => {
        const left = Math.min(Math.max(moveEvent.clientX - offsetX, 0), window.innerWidth - 120);
        const top = Math.min(Math.max(moveEvent.clientY - offsetY, 0), window.innerHeight - 40);
        dock.style.left = `${left}px`;
        dock.style.top = `${top}px`;
        dock.style.right = "auto";
        dock.style.bottom = "auto";
    };
    const stop = () => {
        document.removeEventListener("mousemove", move);
        document.removeEventListener("mouseup", stop);
    };
    document.addEventListener("mousemove", move);
    document.addEventListener("mouseup", stop);
    event.preventDefault();
});
