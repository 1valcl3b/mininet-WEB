import { canvas, linksLayer } from "./dom.js";

export function createLink(source, target, links, { updateLinks, updateCounters, showToast }) {
    const alreadyExists = links.some(link =>
        (link.source === source && link.target === target) ||
        (link.source === target && link.target === source)
    );

    if (alreadyExists) {
        showToast("These components are already connected.");
        return;
    }

    const line = document.createElementNS("http://www.w3.org/2000/svg", "line");
    line.classList.add("link-line");
    linksLayer.appendChild(line);
    links.push({ source, target, element: line });

    updateLinks(links);
    updateCounters();
    showToast("Link created.");
}

export function updateLinks(links) {
    const canvasRect = canvas.getBoundingClientRect();

    links.forEach(link => {
        const sourceRect = link.source.getBoundingClientRect();
        const targetRect = link.target.getBoundingClientRect();
        const x1 = sourceRect.left + sourceRect.width / 2 - canvasRect.left;
        const y1 = sourceRect.top + sourceRect.height / 2 - canvasRect.top;
        const x2 = targetRect.left + targetRect.width / 2 - canvasRect.left;
        const y2 = targetRect.top + targetRect.height / 2 - canvasRect.top;

        link.element.setAttribute("x1", x1);
        link.element.setAttribute("y1", y1);
        link.element.setAttribute("x2", x2);
        link.element.setAttribute("y2", y2);

        // IP da interface do roteador, perto da ponta dele e um pouco acima da linha.
        (link.labels || []).forEach(({ element, end }) => {
            const [fromX, fromY, toX, toY] = end === "source" ? [x1, y1, x2, y2] : [x2, y2, x1, y1];
            const length = Math.hypot(toX - fromX, toY - fromY) || 1;
            const distance = Math.min(62, length * 0.4);
            const normalX = -(toY - fromY) / length;
            const normalY = (toX - fromX) / length;
            const side = normalY > 0 ? -1 : 1;
            element.setAttribute("x", fromX + (toX - fromX) / length * distance + normalX * 9 * side);
            element.setAttribute("y", fromY + (toY - fromY) / length * distance + normalY * 9 * side + 3);
        });
    });
}
