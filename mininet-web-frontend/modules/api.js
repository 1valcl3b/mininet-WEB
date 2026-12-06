import { session } from "./session.js";

export const API_URL = localStorage.getItem("mininet-web-api-url") || "http://127.0.0.1:3000/api";

export class ApiError extends Error {
    constructor(message, status = 0, issues = []) {
        super(message);
        this.name = "ApiError";
        this.status = status;
        this.issues = issues;
    }
}

async function request(path, { method = "GET", body, auth = true } = {}) {
    const headers = {};
    if (body !== undefined) headers["Content-Type"] = "application/json";
    if (auth && session.token) headers.Authorization = `Bearer ${session.token}`;

    let response;
    try {
        response = await fetch(`${API_URL}${path}`, {
            method,
            headers,
            ...(body !== undefined ? { body: JSON.stringify(body) } : {})
        });
    } catch {
        throw new ApiError("Não foi possível conectar à API local. Verifique se o backend está em execução.");
    }

    const data = response.status === 204 ? {} : await response.json().catch(() => ({}));
    if (!response.ok) {
        if (response.status === 401 && auth) {
            session.clear();
            window.dispatchEvent(new CustomEvent("mininet:session-expired"));
        }
        throw new ApiError(data.error || `Erro da API (${response.status}).`, response.status, data.issues || []);
    }
    return data;
}

export const api = {
    register: (data) => request("/users", { method: "POST", body: data, auth: false }),
    signin: (data) => request("/signin", { method: "POST", body: data, auth: false }),
    me: () => request("/users/me"),
    components: () => request("/components", { auth: false }),
    topologyPlan: (topology) => request("/topology/plan", { method: "POST", body: topology, auth: false }),
    projects: () => request("/projects"),
    createProject: (data) => request("/projects", { method: "POST", body: data }),
    updateProject: (id, data) => request(`/projects/${encodeURIComponent(id)}`, { method: "PUT", body: data }),
    deleteProject: (id) => request(`/projects/${encodeURIComponent(id)}`, { method: "DELETE" }),
    projectHistory: (id) => request(`/projects/${encodeURIComponent(id)}/history`),
    logs: (limit = 50) => request(`/logs?limit=${limit}`),
    runtimeStatus: () => request("/runtime/status"),
    pingall: () => request("/runtime/pingall", { method: "POST", body: {} }),
    terminalTicket: (nodeId) => request("/runtime/terminals", { method: "POST", body: { nodeId } }),
    startProject: (id) => request(`/projects/${encodeURIComponent(id)}/start`, { method: "POST", body: {} }),
    stopProject: (id) => request(`/projects/${encodeURIComponent(id)}/stop`, { method: "POST", body: {} })
};