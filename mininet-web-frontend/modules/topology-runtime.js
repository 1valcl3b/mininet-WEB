const RUNTIME_API_URL = "http://127.0.0.1:3000/topology";

async function requestRuntime(path = "", options = {}) {
    const response = await fetch(`${RUNTIME_API_URL}${path}`, {
        ...options,
        headers: {
            "Content-Type": "application/json",
            ...options.headers
        }
    });
    const result = await response.json();
    if (!response.ok) {
        throw new Error(result.error || `Erro do backend (${response.status}).`);
    }
    return result;
}

export function getTopologyRuntimeStatus() {
    return requestRuntime("/status");
}

export function startTopologyRuntime(topology) {
    return requestRuntime("/start", {
        method: "POST",
        body: JSON.stringify({ topology })
    });
}

export function stopTopologyRuntime() {
    return requestRuntime("/stop", { method: "POST", body: "{}" });
}