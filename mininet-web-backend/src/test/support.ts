import request from "supertest";

import app from "../index.js";

export const http = request(app);

export async function register(username = `user_${crypto.randomUUID().slice(0, 8)}`) {
  const response = await http.post("/api/users").send({
    username,
    password: "topology-secret-123",
  });
  return { ...response.body, response } as {
    user: { id: string; username: string };
    token: string;
    response: request.Response;
  };
}

export function withToken(token: string) {
  return { Authorization: `Bearer ${token}` };
}

export const sampleTopology = {
  version: 1,
  nodes: [
    { id: "host-1", type: "host", x: 80, y: 120 },
    { id: "switch-1", type: "switch", x: 260, y: 120 },
  ],
  links: [{ source: "host-1", target: "switch-1" }],
};