/*
 * Resultado do Pingall no diagrama: uma carta em cada dispositivo testado.
 *   verde piscando: alcançou todos (sem contar os que ninguém alcança)
 *   amarela: deixou de alcançar algum que os outros alcançam
 *   vermelha: não alcançou ninguém, ou ninguém o alcançou
 */

const SVG_NS = "http://www.w3.org/2000/svg";
const STATUS_TEXT = { ok: "comunicação ok", partial: "comunicação parcial", fail: "sem comunicação" };

function envelopeIcon() {
    const svg = document.createElementNS(SVG_NS, "svg");
    svg.setAttribute("viewBox", "0 0 20 14");
    svg.setAttribute("aria-hidden", "true");
    const body = document.createElementNS(SVG_NS, "rect");
    body.setAttribute("x", "1");
    body.setAttribute("y", "1");
    body.setAttribute("width", "18");
    body.setAttribute("height", "12");
    body.setAttribute("rx", "2");
    const flap = document.createElementNS(SVG_NS, "path");
    flap.setAttribute("d", "M1.5 2 10 8.2 18.5 2");
    svg.append(body, flap);
    return svg;
}

export function clearPingResults() {
    document.querySelectorAll(".ping-badge").forEach(badge => badge.remove());
}

export function renderPingResults(result) {
    clearPingResults();
    result.devices.forEach(device => {
        const node = document.querySelector(`.network-node[data-id="${CSS.escape(device.id)}"]`);
        if (!node) return;
        const badge = document.createElement("span");
        badge.className = `ping-badge ping-${device.status}`;
        const lines = [`Pingall: ${STATUS_TEXT[device.status]} (alcançou ${device.reached}/${device.total})`, `IP testado: ${device.address}`];
        if (device.unreachable.length) lines.push(`Sem resposta de: ${device.unreachable.join(", ")}`);
        badge.title = lines.join("\n");
        badge.append(envelopeIcon());
        node.appendChild(badge);
    });
}
