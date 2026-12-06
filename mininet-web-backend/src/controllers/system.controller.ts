import type { Request, Response } from "express";

/** Componentes da paleta do editor. */
const components = [
  { id: "host", type: "host", label: "Host" },
  { id: "switch", type: "switch", label: "Switch" },
  { id: "controller", type: "controller", label: "Controller" },
  { id: "router", type: "router", label: "Router" },
  { id: "nat", type: "nat", label: "NAT" },
];

async function health(_req: Request, res: Response) {
  return res.json({ status: "ok" });
}

async function readComponents(_req: Request, res: Response) {
  return res.json(components);
}

export default { health, readComponents };
