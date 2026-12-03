import {
    aboutButton,
    accountButton,
    accountCloseButton,
    accountDialog,
    accountUsernameInput,
    accountError,
    accountForm,
    accountModeButton,
    accountName,
    accountPasswordInput,
    accountSubmitButton,
    accountTitle,
    activateLinkButton,
    applyPythonButton,
    cancelLinkButton,
    canvas,
    clearSelectionButton,
    componentList,
    deleteButton,
    deleteSelectedButton,
    discardPythonButton,
    exportPythonButton,
    fileInput,
    fitTopologyButton,
    historyCloseButton,
    historyDialog,
    historyList,
    linkButton,
    logsButton,
    logsCloseButton,
    logsDialog,
    logsList,
    modeIndicator,
    newFileButton,
    openFileButton,
    pingallButton,
    pythonCode,
    pythonPanel,
    pythonStatus,
    projectCloseButton,
    projectDeleteButton,
    projectDescriptionInput,
    projectDialog,
    projectError,
    projectForm,
    projectHistoryButton,
    projectNameInput,
    projectNewButton,
    projectSaveButton,
    projectSelect,
    resetViewButton,
    runPingallButton,
    saveAsButton,
    saveFileButton,
    selectionBox,
    shortcutsButton,
    startTopologyButton,
    stopTopologyButton,
    signoutButton,
    splitViewButton,
    toggleGridButton,
    workspaceContent
} from "./modules/dom.js";
import { api } from "./modules/api.js";
import { session } from "./modules/session.js";
import { createNode as buildNode } from "./modules/nodes.js";
import { createLink as buildLink, updateLinks } from "./modules/links.js";
import { downloadTopology, exportPythonTopology, generatePythonTopology, getTopologyData, openTopology, parsePythonTopology } from "./modules/topology-io.js";
import { getTopologyRuntimeStatus, startTopologyRuntime, stopTopologyRuntime } from "./modules/topology-runtime.js";
import { links, nodeSequences, resetNodeSequences, selectedNodes } from "./modules/state.js";
import { getCanvasPoint, showToast, updateCounters } from "./modules/ui.js";
import { loadComponents } from "./modules/components.js";

let selectedNode = null;
let linkMode = false;
let linkSource = null;
let draggingNode = null;
let draggingNodes = [];
let dragStartX = 0;
let dragStartY = 0;
let draggingMoved = false;
let selectingNodes = false;
let selectionMoved = false;
let selectionStartX = 0;
let selectionStartY = 0;
let pythonCodeDirty = false;
let runtimeStatus = "stopped";
let runtimePollTimer = null;
let topologySaveTimer = null;
let restoringTopology = false;
let topologyDirty = false;
let accountMode = "signin";
let projects = [];
let currentProjectId = null;
let activeRuntimeProjectId = null;
const TOPOLOGY_STORAGE_KEY = "mininet-web-topology-v1";

function topologyStorageKey() {
    return session.user ? `${TOPOLOGY_STORAGE_KEY}:${session.user.id}` : TOPOLOGY_STORAGE_KEY;
}

function persistTopology() {
    if (restoringTopology) {
        return;
    }
    topologyDirty = true;
    clearTimeout(topologySaveTimer);
    topologySaveTimer = setTimeout(() => {
        try {
            localStorage.setItem(topologyStorageKey(), JSON.stringify(getTopologyData(links)));
        } catch (error) {
            console.error("Could not persist topology:", error);
            showToast("Não foi possível salvar o rascunho local da topologia.");
        }
    }, 180);
}

function restoreTopology(topologyData = undefined) {
    const restoredFromLocalDraft = topologyData === undefined;
    let savedTopology = topologyData;
    if (savedTopology === undefined) {
        try {
            savedTopology = JSON.parse(localStorage.getItem(topologyStorageKey()));
        } catch (error) {
            console.error("Could not read saved topology:", error);
            return;
        }
    }
    if (!savedTopology || savedTopology.version !== 1 || !Array.isArray(savedTopology.nodes) || !Array.isArray(savedTopology.links)) {
        return;
    }

    const nodesById = new Map();
    restoringTopology = true;
    try {
        clearTopology();
        savedTopology.nodes.forEach(savedNode => {
            if (!savedNode || typeof savedNode.id !== "string" || typeof savedNode.type !== "string" ||
                !Number.isFinite(Number(savedNode.x)) || !Number.isFinite(Number(savedNode.y))) {
                return;
            }
            const node = createNode(savedNode.type, Number(savedNode.x) + 36, Number(savedNode.y) + 31);
            if (!node) {
                return;
            }
            node.dataset.id = savedNode.id;
            const sequence = Number(savedNode.id.match(new RegExp(`^${savedNode.type}[-_](\\d+)$`))?.[1]);
            if (Number.isFinite(sequence)) {
                nodeSequences[savedNode.type] = Math.max(nodeSequences[savedNode.type] || 0, sequence);
            }
            const name = node.querySelector(".node-name");
            if (name) {
                const generatedId = savedNode.id.match(new RegExp(`^${savedNode.type}[-_](\\d+)$`));
                name.textContent = generatedId
                    ? `${savedNode.type.charAt(0)}${generatedId[1]}`
                    : savedNode.id;
            }
            nodesById.set(savedNode.id, node);
        });

        savedTopology.links.forEach(savedLink => {
            const source = nodesById.get(savedLink?.source);
            const target = nodesById.get(savedLink?.target);
            if (source && target) {
                createLink(source, target);
            }
        });
    } finally {
        restoringTopology = false;
    }
    updateCounters(links);
    updateLinks(links);
    syncPythonEditor(true);
    topologyDirty = restoredFromLocalDraft && (savedTopology.nodes.length > 0 || savedTopology.links.length > 0);
}

function syncPythonEditor(force = false) {
    if (pythonCodeDirty && !force) {
        pythonStatus.textContent = "Topologia atualizada; código tem alterações pendentes.";
        return;
    }

    pythonCode.value = generatePythonTopology(links);
    pythonCodeDirty = false;
    pythonStatus.textContent = "Sincronizado";
    pythonStatus.classList.remove("error");
    applyPythonButton.disabled = true;
    discardPythonButton.disabled = true;
}

function closeMenus() {
    document.querySelectorAll(".dropdown-menu.open").forEach(menu => {
        menu.classList.remove("open");
    });
    document.querySelectorAll(".menu-button[aria-expanded='true']").forEach(button => {
        button.setAttribute("aria-expanded", "false");
    });
}

function renderAccountState() {
    const user = session.user;
    accountButton.hidden = Boolean(user);
    accountName.hidden = !user;
    accountName.textContent = user?.username || "";
    signoutButton.hidden = !user;
    projectNewButton.disabled = false;
    projectSelect.disabled = !user || projects.length === 0;
    projectSaveButton.disabled = false;
    projectHistoryButton.disabled = !user || !currentProjectId;
    projectDeleteButton.disabled = !user || !currentProjectId;
    logsButton.disabled = !user;
}

function renderProjectOptions() {
    const placeholder = document.createElement("option");
    placeholder.value = "";
    placeholder.textContent = projects.length ? "Selecione um projeto" : "Sem projetos";
    projectSelect.replaceChildren(placeholder);
    projects.forEach(project => {
        const option = document.createElement("option");
        option.value = project.id;
        option.textContent = project.name;
        projectSelect.append(option);
    });
    projectSelect.value = currentProjectId || "";
    renderAccountState();
}

function setAccountMode(mode) {
    accountMode = mode;
    const registering = mode === "signup";
    accountTitle.textContent = registering ? "Criar conta" : "Entrar";
    accountSubmitButton.textContent = registering ? "Criar conta" : "Entrar";
    accountModeButton.textContent = registering ? "Já tenho uma conta" : "Criar uma conta";
    accountUsernameInput.autocomplete = "username";
    accountPasswordInput.autocomplete = registering ? "new-password" : "current-password";
    accountError.hidden = true;
    accountError.textContent = "";
}

function openAccountDialog(mode = "signin") {
    setAccountMode(mode);
    if (!accountDialog.open) accountDialog.showModal();
}

function requireAccount() {
    if (session.token) return true;
    openAccountDialog("signin");
    return false;
}

async function loadProject(projectId) {
    const project = projects.find(item => item.id === projectId);
    if (!project) return;
    currentProjectId = project.id;
    restoreTopology(project.topology);
    renderProjectOptions();
    activeRuntimeProjectId = null;
    await refreshRuntimeStatus();
}

async function loadProjects(preferredId = currentProjectId) {
    const result = await api.projects();
    projects = result.projects;
    const selected = projects.find(project => project.id === preferredId) || projects[0];
    if (!selected) {
        currentProjectId = null;
        renderProjectOptions();
        return;
    }
    if (topologyDirty && !window.confirm("Carregar o projeto substituirá o rascunho atual. Continuar?")) {
        currentProjectId = null;
        renderProjectOptions();
        return;
    }
    await loadProject(selected.id);
}

async function saveCurrentProject() {
    if (!requireAccount()) return false;
    if (!currentProjectId) {
        showToast("Crie ou selecione um projeto antes de salvar no banco.");
        return false;
    }
    const result = await api.updateProject(currentProjectId, { topology: getTopologyData(links) });
    const index = projects.findIndex(project => project.id === currentProjectId);
    if (index >= 0) projects[index] = result.project;
    topologyDirty = false;
    showToast("Projeto e histórico de configuração salvos.");
    return true;
}

accountButton.addEventListener("click", () => openAccountDialog("signin"));
accountCloseButton.addEventListener("click", () => accountDialog.close());
accountModeButton.addEventListener("click", () => setAccountMode(accountMode === "signin" ? "signup" : "signin"));
accountForm.addEventListener("submit", async event => {
    event.preventDefault();
    accountError.hidden = true;
    accountSubmitButton.disabled = true;
    const data = {
        username: accountUsernameInput.value.trim(),
        password: accountPasswordInput.value
    };
    try {
        const result = accountMode === "signup" ? await api.register(data) : await api.signin(data);
        session.save({ token: result.token, user: result.user });
        accountDialog.close();
        renderProjectOptions();
        await loadProjects(null);
        await refreshRuntimeStatus();
        showToast(`Sessão iniciada como ${result.user.username}.`);
    } catch (error) {
        accountError.textContent = error.message;
        accountError.hidden = false;
    } finally {
        accountSubmitButton.disabled = false;
    }
});

projectNewButton.addEventListener("click", () => {
    if (!requireAccount()) return;
    projectError.hidden = true;
    projectNameInput.value = "";
    projectDescriptionInput.value = "";
    projectDialog.showModal();
});
projectCloseButton.addEventListener("click", () => projectDialog.close());
projectForm.addEventListener("submit", async event => {
    event.preventDefault();
    projectError.hidden = true;
    try {
        const result = await api.createProject({
            name: projectNameInput.value.trim(),
            description: projectDescriptionInput.value.trim(),
            topology: getTopologyData(links)
        });
        projectDialog.close();
        projects.unshift(result.project);
        currentProjectId = result.project.id;
        topologyDirty = false;
        await loadProject(currentProjectId);
        showToast("Projeto criado.");
    } catch (error) {
        projectError.textContent = error.message;
        projectError.hidden = false;
    }
});

projectSaveButton.addEventListener("click", async () => {
    try {
        await saveCurrentProject();
    } catch (error) {
        showToast(error.message);
    }
});

projectSelect.addEventListener("change", async () => {
    const nextId = projectSelect.value;
    if (!nextId || nextId === currentProjectId) return;
    if (topologyDirty && !window.confirm("Descartar as alterações não salvas e abrir outro projeto?")) {
        projectSelect.value = currentProjectId || "";
        return;
    }
    try {
        await loadProject(nextId);
    } catch (error) {
        projectSelect.value = currentProjectId || "";
        showToast(error.message);
    }
});

projectDeleteButton.addEventListener("click", async () => {
    const project = projects.find(item => item.id === currentProjectId);
    if (!project || !window.confirm(`Excluir o projeto “${project.name}” e seu histórico?`)) return;
    try {
        await api.deleteProject(project.id);
        projects = projects.filter(item => item.id !== project.id);
        currentProjectId = null;
        renderProjectOptions();
        clearTopology();
        await loadProjects(null);
        showToast("Projeto excluído.");
    } catch (error) {
        showToast(error.message);
    }
});

projectHistoryButton.addEventListener("click", async () => {
    if (!currentProjectId) return;
    try {
        const result = await api.projectHistory(currentProjectId);
        historyList.replaceChildren();
        result.revisions.forEach(revision => {
            const row = document.createElement("div");
            row.className = "record-item";
            const description = document.createElement("div");
            const title = document.createElement("strong");
            const date = document.createElement("small");
            const restore = document.createElement("button");
            title.textContent = `Versão ${revision.version}`;
            date.textContent = new Date(revision.createdAt).toLocaleString();
            restore.type = "button";
            restore.textContent = "Restaurar";
            restore.addEventListener("click", () => {
                restoreTopology(revision.snapshot);
                topologyDirty = true;
                historyDialog.close();
                showToast(`Versão ${revision.version} carregada. Salve para registrar a restauração.`);
            });
            description.append(title, date);
            row.append(description, restore);
            historyList.append(row);
        });
        if (!result.revisions.length) historyList.textContent = "Nenhuma revisão encontrada.";
        historyDialog.showModal();
    } catch (error) {
        showToast(error.message);
    }
});

historyCloseButton.addEventListener("click", () => historyDialog.close());

logsButton.addEventListener("click", async () => {
    try {
        const result = await api.logs();
        logsList.replaceChildren();
        result.logs.forEach(log => {
            const row = document.createElement("div");
            row.className = "record-item";
            const description = document.createElement("div");
            const title = document.createElement("strong");
            const date = document.createElement("small");
            title.textContent = log.action;
            date.textContent = `${log.project?.name || "Conta"} · ${new Date(log.createdAt).toLocaleString()}`;
            description.append(title, date);
            row.append(description);
            logsList.append(row);
        });
        if (!result.logs.length) logsList.textContent = "Nenhuma atividade registrada.";
        logsDialog.showModal();
    } catch (error) {
        showToast(error.message);
    }
});

logsCloseButton.addEventListener("click", () => logsDialog.close());

signoutButton.addEventListener("click", async () => {
    try {
        const status = await api.runtimeStatus();
        if (status.projectId && ["starting", "running", "stopping"].includes(status.status)) {
            await api.stopProject(status.projectId);
        }
    } catch (error) {
        console.error("Could not stop runtime before signout:", error);
    }
    session.clear();
    projects = [];
    currentProjectId = null;
    activeRuntimeProjectId = null;
    clearTopology();
    renderProjectOptions();
    showToast("Sessão encerrada.");
});

window.addEventListener("mininet:session-expired", () => {
    projects = [];
    currentProjectId = null;
    activeRuntimeProjectId = null;
    clearTopology();
    renderProjectOptions();
    setRuntimeButtons("stopped");
    openAccountDialog("signin");
    showToast("Sua sessão expirou. Entre novamente.");
});

async function initializeAccount() {
    if (!session.token) {
        renderProjectOptions();
        setRuntimeButtons("stopped");
        return;
    }
    try {
        const result = await api.me();
        session.save({ token: session.token, user: result.user });
        renderProjectOptions();
        await loadProjects(null);
    } catch (error) {
        console.error("Could not restore session:", error);
    }
}

document.querySelectorAll(".menu-button").forEach(button => {
    button.addEventListener("click", event => {
        event.stopPropagation();
        const menu = document.getElementById(button.dataset.menuTarget);
        const isOpen = menu.classList.contains("open");

        closeMenus();
        if (!isOpen) {
            menu.classList.add("open");
            button.setAttribute("aria-expanded", "true");
        }
    });
});

document.addEventListener("click", closeMenus);

splitViewButton.addEventListener("click", () => {
    const enabled = splitViewButton.getAttribute("aria-checked") !== "true";
    splitViewButton.setAttribute("aria-checked", String(enabled));
    workspaceContent.classList.toggle("split", enabled);
    pythonPanel.hidden = !enabled;
    if (enabled) {
        requestAnimationFrame(() => updateLinks(links));
    }
    closeMenus();
});

pythonCode.addEventListener("input", () => {
    pythonCodeDirty = true;
    pythonStatus.textContent = "Código editado; aplique para atualizar o diagrama.";
    pythonStatus.classList.remove("error");
    applyPythonButton.disabled = false;
    discardPythonButton.disabled = false;
});

discardPythonButton.addEventListener("click", () => syncPythonEditor(true));
applyPythonButton.addEventListener("click", applyPythonCode);

function clearTopology() {
    links.forEach(link => link.element.remove());
    links.length = 0;
    document.querySelectorAll(".network-node").forEach(node => node.remove());
    selectedNode = null;
    selectedNodes.clear();
    resetNodeSequences();
    clearLinkMode();
    updateCounters(links);
    syncPythonEditor();
    persistTopology();
}

newFileButton.addEventListener("click", () => {
    clearTopology();
    closeMenus();
    showToast("New topology created.");
});

openFileButton.addEventListener("click", () => {
    fileInput.click();
    closeMenus();
});

fileInput.addEventListener("change", event => {
    const [file] = event.target.files;
    if (file) {
        openTopology(file, { clearTopology, createNode, createLink, showToast });
    }
    event.target.value = "";
});

saveFileButton.addEventListener("click", () => {
    downloadTopology(links, showToast);
    closeMenus();
});

saveAsButton.addEventListener("click", () => {
    downloadTopology(links, showToast);
    closeMenus();
});

exportPythonButton.addEventListener("click", () => {
    exportPythonTopology(links, showToast);
    closeMenus();
});

toggleGridButton.addEventListener("click", () => {
    const isHidden = canvas.classList.toggle("grid-hidden");
    toggleGridButton.textContent = isHidden ? "Show Grid" : "Hide Grid";
    closeMenus();
});

function fitTopology() {
    const nodes = [...document.querySelectorAll(".network-node")];
    if (!nodes.length) {
        showToast("No components to fit.");
        return;
    }

    const minX = Math.min(...nodes.map(node => parseFloat(node.style.left)));
    const minY = Math.min(...nodes.map(node => parseFloat(node.style.top)));
    const maxX = Math.max(...nodes.map(node => parseFloat(node.style.left) + node.offsetWidth));
    const maxY = Math.max(...nodes.map(node => parseFloat(node.style.top) + node.offsetHeight));
    const offsetX = (canvas.clientWidth - (maxX - minX)) / 2 - minX;
    const offsetY = (canvas.clientHeight - (maxY - minY)) / 2 - minY;

    nodes.forEach(node => {
        node.style.left = `${Math.max(0, parseFloat(node.style.left) + offsetX)}px`;
        node.style.top = `${Math.max(0, parseFloat(node.style.top) + offsetY)}px`;
    });
    updateLinks(links);
    syncPythonEditor();
    persistTopology();
    showToast("Topology fitted to view.");
}

fitTopologyButton.addEventListener("click", () => {
    fitTopology();
    closeMenus();
});

clearSelectionButton.addEventListener("click", () => {
    selectNode(null);
    closeMenus();
    showToast("Selection cleared.");
});

runPingallButton.addEventListener("click", () => {
    pingallButton.click();
    closeMenus();
});

startTopologyButton.addEventListener("click", () => {
    closeMenus();
    startTopology();
});

stopTopologyButton.addEventListener("click", () => {
    closeMenus();
    stopTopology();
});

function setRuntimeButtons(status) {
    const active = ["starting", "running", "stopping", "cleanup-needed"].includes(status);
    startTopologyButton.disabled = !session.token || active || status === "busy";
    stopTopologyButton.disabled = !session.token || !active;
}

async function refreshRuntimeStatus() {
    if (!session.token) {
        runtimeStatus = "stopped";
        activeRuntimeProjectId = null;
        setRuntimeButtons(runtimeStatus);
        return;
    }
    try {
        const status = await getTopologyRuntimeStatus();
        const previousStatus = runtimeStatus;
        runtimeStatus = status.status;
        activeRuntimeProjectId = status.projectId || null;
        setRuntimeButtons(runtimeStatus);

        if (runtimeStatus === "running" && previousStatus !== "running") {
            showToast("Topologia Mininet iniciada.");
        } else if (runtimeStatus === "stopped" && ["running", "stopping"].includes(previousStatus)) {
            showToast("Topologia Mininet parada.");
        } else if (["error", "cleanup-needed"].includes(runtimeStatus) && previousStatus !== runtimeStatus) {
            showToast(status.message || status.output || "O processo Mininet terminou com erro.");
        }

        clearTimeout(runtimePollTimer);
        if (["starting", "running", "stopping", "cleanup-needed"].includes(runtimeStatus)) {
            runtimePollTimer = setTimeout(refreshRuntimeStatus, 1000);
        }
    } catch (error) {
        setRuntimeButtons("stopped");
        if (runtimeStatus !== "unavailable") {
            console.error("Could not read topology runtime status:", error);
        }
        runtimeStatus = "unavailable";
    }
}

async function startTopology() {
    if (!requireAccount()) return;
    if (!currentProjectId) {
        showToast("Crie ou selecione um projeto antes de iniciar.");
        projectNewButton.click();
        return;
    }
    if (pythonCodeDirty) {
        showToast("Aplique ou descarte as alterações Python antes de iniciar.");
        return;
    }
    if (!document.querySelector(".network-node")) {
        showToast("Adicione pelo menos um componente antes de iniciar.");
        return;
    }

    try {
        if (topologyDirty && !(await saveCurrentProject())) return;
    } catch (error) {
        showToast(error.message);
        return;
    }

    runtimeStatus = "starting";
    setRuntimeButtons("starting");
    showToast("Confira o terminal do backend para autenticar o sudo, se solicitado.");
    try {
        const status = await startTopologyRuntime(currentProjectId);
        activeRuntimeProjectId = status.projectId || currentProjectId;
        setRuntimeButtons(status.status);
        await refreshRuntimeStatus();
    } catch (error) {
        runtimeStatus = "stopped";
        setRuntimeButtons(runtimeStatus);
        showToast(error.message);
    }
}

async function stopTopology() {
    if (!requireAccount()) return;
    const projectId = activeRuntimeProjectId || currentProjectId;
    if (!projectId) {
        showToast("Não há topologia deste usuário para parar.");
        return;
    }
    showToast("Parando a topologia Mininet...");
    setRuntimeButtons("stopping");
    try {
        const status = await stopTopologyRuntime(projectId);
        runtimeStatus = status.status;
        setRuntimeButtons(runtimeStatus);
        await refreshRuntimeStatus();
    } catch (error) {
        showToast(error.message);
        await refreshRuntimeStatus();
    }
}

activateLinkButton.addEventListener("click", () => {
    linkButton.click();
    closeMenus();
});

deleteSelectedButton.addEventListener("click", () => {
    deleteButton.click();
    closeMenus();
});

resetViewButton.addEventListener("click", () => {
    canvas.classList.remove("grid-hidden");
    toggleGridButton.textContent = "Hide Grid";
    fitTopology();
    closeMenus();
});

shortcutsButton.addEventListener("click", () => {
    showToast("Delete removes a component. Esc cancels link mode.");
    closeMenus();
});

aboutButton.addEventListener("click", () => {
    showToast("Mininet-WEB - Topology Editor");
    closeMenus();
});

function createNode(type, x, y) {
    const node = buildNode(type, x, y, {
        onDragStart: startNodeDrag,
        onClick: handleNodeClick,
        updateCounters: () => updateCounters(links)
    });
    syncPythonEditor();
    persistTopology();
    return node;
}

loadComponents(componentList, showToast);
restoreTopology();
renderProjectOptions();
setRuntimeButtons("stopped");
initializeAccount();

canvas.addEventListener("dragover", event => {
    event.preventDefault();
    canvas.classList.add("drag-over");
});

canvas.addEventListener("dragleave", () => {
    canvas.classList.remove("drag-over");
});

canvas.addEventListener("drop", event => {
    event.preventDefault();

    canvas.classList.remove("drag-over");

    const type = event.dataTransfer.getData("component-type");

    if (!type) {
        return;
    }

    const point = getCanvasPoint(canvas, event);

    createNode(type, point.x, point.y);
});

/*
 * Arrastar nós já existentes.
 */
function startNodeDrag(event) {
    if (event.button !== 0) {
        return;
    }

    const node = event.currentTarget;

    if (linkMode) {
        return;
    }

    const canvasRect = canvas.getBoundingClientRect();

    draggingNode = node;

    if (!selectedNodes.has(node)) {
        selectNode(node);
    }

    draggingNodes = [...selectedNodes].map(selectedItem => ({
        node: selectedItem,
        x: parseFloat(selectedItem.style.left),
        y: parseFloat(selectedItem.style.top)
    }));
    dragStartX = event.clientX - canvasRect.left;
    dragStartY = event.clientY - canvasRect.top;
    draggingMoved = false;

    document.addEventListener("mousemove", dragNode);
    document.addEventListener("mouseup", stopNodeDrag);
}

function dragNode(event) {
    if (!draggingNode) {
        return;
    }

    const canvasRect = canvas.getBoundingClientRect();

    const deltaX = event.clientX - canvasRect.left - dragStartX;
    const deltaY = event.clientY - canvasRect.top - dragStartY;
    const minDeltaX = Math.max(...draggingNodes.map(item => -item.x));
    const minDeltaY = Math.max(...draggingNodes.map(item => -item.y));
    const maxDeltaX = Math.min(...draggingNodes.map(item => canvas.clientWidth - item.node.offsetWidth - item.x));
    const maxDeltaY = Math.min(...draggingNodes.map(item => canvas.clientHeight - item.node.offsetHeight - item.y));
    const boundedDeltaX = Math.max(minDeltaX, Math.min(deltaX, maxDeltaX));
    const boundedDeltaY = Math.max(minDeltaY, Math.min(deltaY, maxDeltaY));

    draggingNodes.forEach(item => {
        item.node.style.left = `${item.x + boundedDeltaX}px`;
        item.node.style.top = `${item.y + boundedDeltaY}px`;
    });
    draggingMoved = boundedDeltaX !== 0 || boundedDeltaY !== 0;

    updateLinks(links);
    syncPythonEditor();
    persistTopology();
}

function stopNodeDrag() {
    draggingNode = null;
    draggingNodes = [];

    document.removeEventListener("mousemove", dragNode);
    document.removeEventListener("mouseup", stopNodeDrag);
}

/*
 * Seleção e modo de enlace.
 */
function selectNode(node, additive = false) {
    if (!additive) {
        selectedNodes.forEach(item => item.classList.remove("selected"));
        selectedNodes.clear();
    }

    if (!node) {
        selectedNode = null;
        return;
    }

    if (additive && selectedNodes.has(node)) {
        selectedNodes.delete(node);
        node.classList.remove("selected");
    } else {
        selectedNodes.add(node);
        node.classList.add("selected");
    }

    selectedNode = selectedNodes.values().next().value || null;
}

function updateSelectionBox(event) {
    const point = getCanvasPoint(canvas, event);
    const left = Math.min(selectionStartX, point.x);
    const top = Math.min(selectionStartY, point.y);
    const width = Math.abs(point.x - selectionStartX);
    const height = Math.abs(point.y - selectionStartY);
    selectionMoved = width > 2 || height > 2;

    if (!selectionMoved) {
        return;
    }

    selectionBox.style.display = "block";
    selectionBox.style.left = `${left}px`;
    selectionBox.style.top = `${top}px`;
    selectionBox.style.width = `${width}px`;
    selectionBox.style.height = `${height}px`;

    const selectionRect = {
        left,
        top,
        right: left + width,
        bottom: top + height
    };

    document.querySelectorAll(".network-node").forEach(node => {
        const nodeRect = {
            left: parseFloat(node.style.left),
            top: parseFloat(node.style.top),
            right: parseFloat(node.style.left) + node.offsetWidth,
            bottom: parseFloat(node.style.top) + node.offsetHeight
        };
        const intersects = nodeRect.left < selectionRect.right &&
            nodeRect.right > selectionRect.left &&
            nodeRect.top < selectionRect.bottom &&
            nodeRect.bottom > selectionRect.top;

        node.classList.toggle("selected", intersects);
        if (intersects) {
            selectedNodes.add(node);
        } else {
            selectedNodes.delete(node);
        }
    });
    selectedNode = selectedNodes.values().next().value || null;
}

function startSelection(event) {
    const clickedNode = event.target.closest?.(".network-node");

    if (linkMode || event.button !== 0 || clickedNode) {
        return;
    }

    event.preventDefault();
    const point = getCanvasPoint(canvas, event);
    selectingNodes = true;
    selectionMoved = false;
    selectionStartX = point.x;
    selectionStartY = point.y;
    selectionBox.style.display = "none";

    selectNode(null);

    document.addEventListener("mousemove", updateSelectionBox);
    document.addEventListener("mouseup", stopSelection);
}

function stopSelection() {
    if (!selectingNodes) {
        return;
    }

    selectingNodes = false;
    selectionBox.style.display = "none";
    document.removeEventListener("mousemove", updateSelectionBox);
    document.removeEventListener("mouseup", stopSelection);
}

function handleNodeClick(event) {
    event.stopPropagation();

    const node = event.currentTarget;

    if (!linkMode) {
        if (draggingMoved) {
            draggingMoved = false;
            return;
        }
        selectNode(node);
        return;
    }

    if (!linkSource) {
        linkSource = node;
        node.classList.add("link-source");
        showToast("First selected component.");
        return;
    }

    if (linkSource === node) {
        showToast("Select a second component.");
        return;
    }

    createLink(linkSource, node);

    linkSource.classList.remove("link-source");
    linkSource = null;
}

canvas.addEventListener("mousedown", startSelection);

function activateLinkMode() {
    linkMode = !linkMode;

    linkButton.classList.toggle("active", linkMode);
    modeIndicator.classList.toggle("hidden", !linkMode);

    if (!linkMode) {
        clearLinkMode();
    } else {
        showToast("Link Mode: click on two components.");
    }
}

function clearLinkMode() {
    linkMode = false;
    linkSource = null;

    document.querySelectorAll(".link-source").forEach(node => {
        node.classList.remove("link-source");
    });

    linkButton.classList.remove("active");
    modeIndicator.classList.add("hidden");
}

linkButton.addEventListener("click", activateLinkMode);
cancelLinkButton.addEventListener("click", clearLinkMode);

/*
 * Criar enlace entre dois nós.
 */
function createLink(source, target) {
    const link = buildLink(source, target, links, {
        updateLinks,
        updateCounters: () => updateCounters(links),
        showToast
    });
    syncPythonEditor();
    persistTopology();
    return link;
}

function applyPythonCode() {
    try {
        const topology = parsePythonTopology(pythonCode.value);
        const positions = new Map([...document.querySelectorAll(".network-node")].map(node => [
            node.dataset.id.replace(/[^a-zA-Z0-9_]/g, "_"),
            { x: parseFloat(node.style.left), y: parseFloat(node.style.top) }
        ]));
        const nodesByName = new Map();

        clearTopology();
        topology.nodes.forEach((savedNode, index) => {
            const position = positions.get(savedNode.name) || {
                x: 70 + (index % 4) * 150,
                y: 70 + Math.floor(index / 4) * 130
            };
            const node = createNode(savedNode.type, position.x + 36, position.y + 31);
            if (node) {
                node.dataset.id = savedNode.id;
                node.querySelector(".node-name").textContent = savedNode.name;
                nodesByName.set(savedNode.name, node);
            }
        });

        topology.links.forEach(link => createLink(nodesByName.get(link.source), nodesByName.get(link.target)));
        pythonCodeDirty = false;
        syncPythonEditor(true);
        persistTopology();
        showToast("Diagrama atualizado a partir do código.");
    } catch (error) {
        pythonStatus.textContent = error.message;
        pythonStatus.classList.add("error");
    }
}

/*
 * Excluir o nó selecionado e seus enlaces.
 */
deleteButton.addEventListener("click", () => {
    if (!selectedNodes.size) {
        showToast("No component selected.");
        return;
    }

    for (let i = links.length - 1; i >= 0; i--) {
        if (
            selectedNodes.has(links[i].source) ||
            selectedNodes.has(links[i].target)
        ) {
            links[i].element.remove();
            links.splice(i, 1);
        }
    }

    selectedNodes.forEach(node => node.remove());
    selectedNodes.clear();

    selectedNode = null;

    updateCounters(links);
    updateLinks(links);
    syncPythonEditor();
    persistTopology();

    showToast("Componente removido.");
});

/*
 * Clique no canvas limpa a seleção.
 */
canvas.addEventListener("click", event => {
    const clickedNode = event.target.closest?.(".network-node");

    if (!clickedNode && !linkMode && !selectionMoved) {
        selectNode(null);
    }
    selectionMoved = false;
});

/*
 * Pingall é apenas demonstrativo nesta etapa.
 */
pingallButton.addEventListener("click", () => {
    const nodes = document.querySelectorAll(".network-node").length;

    if (nodes < 2) {
        showToast("Add at least two components..");
        return;
    }

    showToast("Pingall test executed.");
});

window.addEventListener("resize", () => updateLinks(links));


document.addEventListener("keydown", event => {
    if (event.key === "Delete") {
        deleteButton.click();
    }

    const activeElement = document.activeElement;
    const isEditing = activeElement &&
        ["INPUT", "TEXTAREA", "SELECT"].includes(activeElement.tagName);

    if (event.key.toLowerCase() === "e" && !isEditing) {
        activateLinkMode();
    }

    if (event.key === "Escape") {
        if (linkMode) {
            clearLinkMode();
            showToast("Mode Enlace cancelled.");
        }
    }
});