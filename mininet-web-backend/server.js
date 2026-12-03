const { spawn } = require("node:child_process");
const fs = require("node:fs/promises");
const http = require("node:http");
const path = require("node:path");

const HOST = "127.0.0.1";
const PORT = Number(process.env.PORT || 3000);
const MAX_BODY_SIZE = 1024 * 1024;
const MAX_NODES = 200;
const MAX_LINKS = 500;
const backendDirectory = __dirname;
const topologyFile = path.join(backendDirectory, "topo.py");
const allowedNodeTypes = new Set(["host", "switch", "router", "controller", "nat"]);

const runtime = {
    phase: "stopped",
    child: null,
    stdout: "",
    stderr: "",
    exitCode: null,
    signal: null,
    stopTimer: null,
    message: ""
};

function appendOutput(current, chunk) {
    return (current + chunk.toString()).slice(-8000);
}

function validateTopology(topology) {
    if (!topology || topology.version !== 1 || !Array.isArray(topology.nodes) || !Array.isArray(topology.links)) {
        throw new Error("Formato de topologia inválido.");
    }
    if (topology.nodes.length < 1 || topology.nodes.length > MAX_NODES || topology.links.length > MAX_LINKS) {
        throw new Error(`A topologia deve ter de 1 a ${MAX_NODES} nós e no máximo ${MAX_LINKS} enlaces.`);
    }

    const nodesById = new Map();
    const names = new Set();
    const nodes = topology.nodes.map(node => {
        if (!node || typeof node.id !== "string" || !allowedNodeTypes.has(node.type)) {
            throw new Error("A topologia contém um nó inválido ou não suportado.");
        }
        if (!/^[A-Za-z_][A-Za-z0-9_-]*$/.test(node.id)) {
            throw new Error(`Identificador de nó inválido: ${node.id}.`);
        }
        const name = node.id.replace(/[^A-Za-z0-9_]/g, "_");
        if (!/^[A-Za-z_]/.test(name) || names.has(name)) {
            throw new Error(`Identificador de nó inválido ou duplicado: ${node.id}.`);
        }
        names.add(name);
        nodesById.set(node.id, name);
        return { name, type: node.type };
    });

    const linkPairs = new Set();
    const links = topology.links.map(link => {
        if (!link || typeof link.source !== "string" || typeof link.target !== "string") {
            throw new Error("A topologia contém um enlace inválido.");
        }
        const source = nodesById.get(link.source);
        const target = nodesById.get(link.target);
        if (!source || !target || source === target) {
            throw new Error(`O enlace ${link.source} -> ${link.target} referencia nós inválidos.`);
        }
        const pair = [source, target].sort().join("\0");
        if (linkPairs.has(pair)) {
            throw new Error(`Enlace duplicado: ${source} -> ${target}.`);
        }
        linkPairs.add(pair);
        return { source, target };
    });

    return { nodes, links };
}

function generateManagedPython(topology) {
    const { nodes, links } = validateTopology(topology);
    const switches = nodes.filter(node => node.type === "switch").map(node => node.name);
    const lines = [
        "#!/usr/bin/env python3",
        "import subprocess",
        "import signal",
        "import time",
        "from mininet.log import setLogLevel",
        "from mininet.net import Mininet",
        "from mininet.node import Host, Node, OVSSwitch",
        "from mininet.nodelib import NAT",
        "from mininet.topo import Topo",
        "",
        "",
        "class GeneratedTopology(Topo):",
        "    def build(self):"
    ];

    nodes.forEach(({ name, type }) => {
        if (type === "switch") {
            lines.push(`        self.addSwitch('${name}', cls=OVSSwitch, failMode='standalone')`);
        } else if (type === "nat") {
            lines.push(`        self.addNode('${name}', cls=NAT)`);
        } else if (type === "router") {
            lines.push(`        self.addNode('${name}', cls=Node)`);
        } else {
            if (type === "controller") {
                lines.push("        # mininet-web-type: controller");
            }
            lines.push(`        self.addHost('${name}', cls=Host)`);
        }
    });

    links.forEach(({ source, target }) => {
        lines.push(`        self.addLink('${source}', '${target}')`);
    });

    lines.push(
        "",
        "",
        "def run():",
        "    net = Mininet(topo=GeneratedTopology(), controller=None)",
        "    def handle_stop(_signum, _frame):",
        "        raise KeyboardInterrupt()",
        "",
        "    signal.signal(signal.SIGTERM, handle_stop)",
        "    try:",
        "        net.start()",
        "        while True:",
        "            time.sleep(1)",
        "    except KeyboardInterrupt:",
        "        pass",
        "    finally:",
        "        try:",
        "            net.stop()",
        "        finally:",
        `            for bridge in ${JSON.stringify(switches)}:`,
        "                subprocess.run(['ovs-vsctl', '--if-exists', 'del-br', bridge], check=False)",
        "",
        "",
        "if __name__ == '__main__':",
        "    setLogLevel('info')",
        "    run()",
        ""
    );
    return lines.join("\n");
}

function getStatus() {
    return {
        status: runtime.phase,
        file: "topo.py",
        output: `${runtime.stdout}${runtime.stderr}`.slice(-8000),
        message: runtime.message,
        exitCode: runtime.exitCode,
        signal: runtime.signal
    };
}

function isLoopbackOrigin(origin) {
    if (!origin) {
        return true;
    }
    try {
        const parsed = new URL(origin);
        return ["http:", "https:"].includes(parsed.protocol) &&
            ["localhost", "127.0.0.1", "[::1]"].includes(parsed.hostname);
    } catch {
        return false;
    }
}

function sendJson(response, statusCode, payload, origin) {
    response.writeHead(statusCode, {
        "Access-Control-Allow-Origin": origin || "null",
        "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
        "Access-Control-Allow-Headers": "Content-Type",
        "Cache-Control": "no-store",
        "Content-Type": "application/json; charset=utf-8",
        "Vary": "Origin"
    });
    response.end(JSON.stringify(payload));
}

function readJson(request) {
    return new Promise((resolve, reject) => {
        let body = "";
        request.setEncoding("utf8");
        request.on("data", chunk => {
            body += chunk;
            if (Buffer.byteLength(body) > MAX_BODY_SIZE) {
                reject(Object.assign(new Error("Requisição muito grande."), { statusCode: 413 }));
                request.destroy();
            }
        });
        request.on("end", () => {
            try {
                resolve(JSON.parse(body));
            } catch {
                reject(Object.assign(new Error("JSON inválido."), { statusCode: 400 }));
            }
        });
        request.on("error", reject);
    });
}

function authenticateSudo() {
    return new Promise((resolve, reject) => {
        const auth = spawn("sudo", ["-v"], { stdio: "inherit" });
        const timeout = setTimeout(() => {
            auth.kill("SIGTERM");
            reject(new Error("A autenticação sudo expirou. Tente iniciar novamente."));
        }, 120000);

        auth.once("error", error => {
            clearTimeout(timeout);
            reject(new Error(`Não foi possível executar sudo: ${error.message}`));
        });
        auth.once("close", code => {
            clearTimeout(timeout);
            if (code === 0) {
                resolve();
            } else {
                reject(new Error("Autenticação sudo cancelada ou não autorizada."));
            }
        });
    });
}

function startProcess() {
    runtime.phase = "starting";
    runtime.stdout = "";
    runtime.stderr = "";
    runtime.exitCode = null;
    runtime.signal = null;
    runtime.message = "";

    const child = spawn("sudo", ["-n", "python3", topologyFile], {
        cwd: backendDirectory,
        env: { ...process.env, PYTHONUNBUFFERED: "1" },
        stdio: ["ignore", "pipe", "pipe"]
    });
    runtime.child = child;
    child.stdout.on("data", chunk => {
        runtime.stdout = appendOutput(runtime.stdout, chunk);
    });
    child.stderr.on("data", chunk => {
        runtime.stderr = appendOutput(runtime.stderr, chunk);
    });
    child.once("spawn", () => {
        if (runtime.phase === "starting") {
            runtime.phase = "running";
        }
    });
    child.once("error", error => {
        runtime.phase = "error";
        runtime.stderr = appendOutput(runtime.stderr, `${error.message}\n`);
        runtime.child = null;
    });
    child.once("close", (code, signal) => {
        clearTimeout(runtime.stopTimer);
        runtime.stopTimer = null;
        runtime.exitCode = code;
        runtime.signal = signal;
        runtime.phase = code === 0 || ["SIGINT", "SIGTERM"].includes(signal) ? "stopped" : "error";
        if (signal === "SIGKILL") {
            runtime.message = "O processo foi encerrado à força; interfaces podem ter ficado no sistema. Use sudo mn -c somente se não houver outras redes Mininet ativas.";
        } else if (runtime.phase === "error") {
            runtime.message = "O processo Mininet terminou com erro.";
        }
        runtime.child = null;
    });
}

async function stopProcess() {
    if (!runtime.child) {
        return;
    }
    runtime.phase = "stopping";
    runtime.child.kill("SIGTERM");
    clearTimeout(runtime.stopTimer);
    runtime.stopTimer = setTimeout(() => {
        if (runtime.child) {
            runtime.phase = "cleanup-needed";
            runtime.message = "O Mininet ainda está limpando a topologia. Aguarde; o processo não será morto à força.";
        }
    }, 10000);
    runtime.stopTimer.unref();
}

async function handleRequest(request, response) {
    const origin = request.headers.origin;
    if (!isLoopbackOrigin(origin)) {
        sendJson(response, 403, { error: "Origem não permitida." }, null);
        return;
    }
    if (request.method === "OPTIONS") {
        sendJson(response, 204, {}, origin);
        return;
    }

    const url = new URL(request.url, `http://${HOST}:${PORT}`);
    try {
        if (request.method === "GET" && url.pathname === "/components") {
            const database = JSON.parse(await fs.readFile(path.join(backendDirectory, "db.json"), "utf8"));
            sendJson(response, 200, database.components, origin);
            return;
        }
        if (request.method === "GET" && url.pathname === "/topology/status") {
            sendJson(response, 200, getStatus(), origin);
            return;
        }
        if (request.method === "POST" && url.pathname === "/topology/start") {
            if (runtime.child || ["starting", "running", "stopping"].includes(runtime.phase)) {
                sendJson(response, 409, { error: "Já existe uma topologia em execução ou iniciando." }, origin);
                return;
            }
            const requestData = await readJson(request);
            const pythonScript = generateManagedPython(requestData.topology);
            await authenticateSudo();
            await fs.writeFile(topologyFile, pythonScript, { encoding: "utf8", mode: 0o644 });
            startProcess();
            sendJson(response, 202, getStatus(), origin);
            return;
        }
        if (request.method === "POST" && url.pathname === "/topology/stop") {
            await stopProcess();
            sendJson(response, 202, getStatus(), origin);
            return;
        }
        sendJson(response, 404, { error: "Rota não encontrada." }, origin);
    } catch (error) {
        const statusCode = error.statusCode || (error.message.startsWith("Autenticação sudo") ? 403 : 400);
        sendJson(response, statusCode, { error: error.message }, origin);
    }
}

function createServer() {
    return http.createServer((request, response) => {
        handleRequest(request, response).catch(error => {
            if (!response.headersSent) {
                sendJson(response, 500, { error: "Erro interno do backend." }, request.headers.origin);
            }
            console.error("Backend request failed:", error);
        });
    });
}

if (require.main === module) {
    const server = createServer();
    server.listen(PORT, HOST, () => {
        console.log(`Mininet-WEB backend listening at http://${HOST}:${PORT}`);
    });

    const shutdown = () => {
        server.close();
        if (runtime.child) {
            runtime.phase = "stopping";
            stopProcess();
        }
    };
    process.once("SIGINT", shutdown);
    process.once("SIGTERM", shutdown);
}

module.exports = { createServer, generateManagedPython, validateTopology };