import { api } from "./api.js";

export function getTopologyRuntimeStatus() {
    return api.runtimeStatus();
}

export function startTopologyRuntime(projectId) {
    return api.startProject(projectId);
}

export function stopTopologyRuntime(projectId) {
    return api.stopProject(projectId);
}