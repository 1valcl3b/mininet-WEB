import { linksLayer } from "./dom.js";

/*
 * Mostra no diagrama o plano de endereçamento calculado pelo backend:
 * cor por rede, IP de cada host, IPs dos roteadores nos enlaces e a lista de redes.
 */

const LAN_COLORS = ["#1f77b4", "#2ca02c", "#d62728", "#9467bd", "#e67e00", "#0f9fb3", "#8c564b", "#c2459a"];
const P2P_COLOR = "#6e7681";
const SVG_NS = "http://www.w3.org/2000/svg";

const networkList = document.getElementById("network-list");

function displayName(nodeId) {
    return document.querySelector(`.network-node[data-id="${CSS.escape(nodeId)}"] .node-name`)?.textContent || nodeId;
}

function withoutPrefix(address) {
    return address.split("/")[0];
}

export function clearAddressing(links) {
    document.querySelectorAll(".network-node").forEach(node => {
        node.style.removeProperty("--net-color");
        node.classList.remove("in-network");
        node.querySelector(".node-address")?.remove();
    });
    links.forEach(link => {
        link.element.style.removeProperty("--net-color");
        link.element.classList.remove("p2p");
        link.labels = [];
    });
    // Inclui rótulos de enlaces já apagados do diagrama.
    linksLayer.querySelectorAll(".link-address").forEach(label => label.remove());
    renderNetworkList(null, new Map());
}

export function renderAddressing(plan, links) {
    clearAddressing(links);

    const colorOf = new Map();
    let lanIndex = 0;
    plan.networks.forEach(network => {
        colorOf.set(network.id, network.kind === "lan" ? LAN_COLORS[lanIndex++ % LAN_COLORS.length] : P2P_COLOR);
    });

    const elements = new Map([...document.querySelectorAll(".network-node")].map(node => [node.dataset.id, node]));
    const plannedNodes = new Map(plan.nodes.map(node => [node.id, node]));
    plan.nodes.forEach(planned => {
        const element = elements.get(planned.id);
        if (!element) return;
        if (planned.networkId && planned.type !== "router") {
            element.style.setProperty("--net-color", colorOf.get(planned.networkId));
            element.classList.add("in-network");
        }
        if (planned.address) {
            const label = document.createElement("div");
            label.className = "node-address";
            label.textContent = withoutPrefix(planned.address);
            label.title = planned.gateway
                ? `${planned.address} · gateway ${planned.gateway}`
                : `${planned.address} · sem gateway (rede sem roteador)`;
            element.appendChild(label);
        }
    });

    const interfacesByLink = new Map();
    plan.interfaces.forEach(item => {
        const list = interfacesByLink.get(item.linkIndex) || [];
        list.push(item);
        interfacesByLink.set(item.linkIndex, list);
    });

    // A ordem de `links` é a mesma de topology.links enviada ao backend.
    links.forEach((link, index) => {
        const interfaces = interfacesByLink.get(index) || [];
        const networkId = interfaces[0]?.networkId || plannedNodes.get(link.source.dataset.id)?.networkId;
        const network = plan.networks.find(item => item.id === networkId);
        if (network) {
            link.element.style.setProperty("--net-color", colorOf.get(network.id));
            link.element.classList.toggle("p2p", network.kind === "p2p");
        }
        interfaces.forEach(item => {
            if (!item.address) return;
            const text = document.createElementNS(SVG_NS, "text");
            text.classList.add("link-address");
            text.textContent = withoutPrefix(item.address);
            text.style.setProperty("--net-color", colorOf.get(item.networkId));
            linksLayer.appendChild(text);
            link.labels.push({ element: text, end: link.source.dataset.id === item.nodeId ? "source" : "target" });
        });
    });

    renderNetworkList(plan, colorOf);
}

function renderNetworkList(plan, colorOf) {
    if (!networkList) return;
    networkList.replaceChildren();
    if (!plan || !plan.networks.length) {
        const empty = document.createElement("span");
        empty.className = "network-empty";
        empty.textContent = "As redes aparecem aqui ao ligar hosts, switches e roteadores.";
        networkList.append(empty);
        return;
    }

    // A saída para a internet vem primeiro: é a informação mais fácil de perder numa lista longa.
    (plan.uplinks || []).forEach(uplink => {
        const item = document.createElement("div");
        item.className = "network-item network-item-internet";
        item.title = `${displayName(uplink.natId)} sai pela máquina (interface ${uplink.hostInterface}, ${uplink.hostAddress})`;
        const swatch = document.createElement("span");
        swatch.className = "network-swatch network-swatch-internet";
        const label = document.createElement("strong");
        label.textContent = "Internet";
        const detail = document.createElement("span");
        detail.className = "network-detail";
        detail.textContent = `via ${displayName(uplink.natId)} · ${uplink.subnet}`;
        item.append(swatch, label, detail);
        networkList.append(item);
    });

    plan.networks.forEach(network => {
        const item = document.createElement("div");
        item.className = "network-item";
        const swatch = document.createElement("span");
        swatch.className = "network-swatch";
        swatch.style.background = colorOf.get(network.id);
        const subnet = document.createElement("strong");
        subnet.textContent = network.subnet;
        const detail = document.createElement("span");
        detail.className = "network-detail";
        if (network.kind === "p2p") {
            detail.textContent = network.routers.map(displayName).join(" ↔ ");
        } else {
            const hosts = network.members.filter(id => !document.querySelector(`.network-node[data-id="${CSS.escape(id)}"][data-type="switch"]`)).length;
            const gateway = network.gateway ? `gw ${network.gateway}` : "sem roteador";
            detail.textContent = `${gateway} · ${hosts} ${hosts === 1 ? "host" : "hosts"}`;
        }
        item.append(swatch, subnet, detail);
        networkList.append(item);
    });

    plan.warnings.forEach(warning => {
        const item = document.createElement("div");
        item.className = "network-warning";
        item.textContent = warning;
        networkList.append(item);
    });
}
