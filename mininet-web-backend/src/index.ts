import { pathToFileURL } from "node:url";

import express from "express";
import morgan from "morgan";
import swaggerUi from "swagger-ui-express";

import { listComponents } from "./controllers/components.controller.js";
import { plan as planTopology } from "./controllers/topology.controller.js";
import swaggerSpec from "./docs/swagger.js";
import { errorHandler, notFoundHandler } from "./middlewares/errorHandlers.js";
import { corsMiddleware } from "./middlewares/cors.js";
import { isAuthenticated } from "./middlewares/isAuthenticated.js";
import { validate } from "./middlewares/validate.js";
import { attachTerminalServer } from "./realtime/terminalSocket.js";
import authRoutes from "./routes/auth.routes.js";
import logsRoutes from "./routes/logs.routes.js";
import projectsRoutes from "./routes/projects.routes.js";
import usersRoutes from "./routes/users.routes.js";
import { terminalRequestSchema } from "./schemas/runtime.schema.js";
import { createTerminalTicket } from "./services/terminalSessions.js";
import { getRuntimeStatus, stopRuntimeOnShutdown } from "./services/topologyRuntime.js";

const app = express();

app.disable("x-powered-by");
if (process.env.NODE_ENV !== "test") {
  // O frontend consulta o status a cada segundo; logar isso esconde o que importa.
  app.use(morgan("dev", { skip: (req) => req.method === "GET" && req.originalUrl === "/api/runtime/status" }));
}
app.use(corsMiddleware);
app.use(express.json({ limit: "1mb" }));

app.get("/api/health", (_req, res) => res.json({ status: "ok" }));
app.get("/api/components", listComponents);
app.post("/api/topology/plan", planTopology);
app.get("/api/docs.json", (_req, res) => res.json(swaggerSpec));
app.use("/api/docs", swaggerUi.serve, swaggerUi.setup(swaggerSpec, {
  customSiteTitle: "Mininet-WEB API",
  swaggerOptions: { persistAuthorization: true },
}));

app.use("/api/users", usersRoutes);
app.use("/api", authRoutes);
app.use("/api/projects", projectsRoutes);
app.use("/api/logs", logsRoutes);
app.get("/api/runtime/status", isAuthenticated, (req, res) => res.json(getRuntimeStatus(req.userId!)));
app.post("/api/runtime/terminals", isAuthenticated, validate(terminalRequestSchema), (req, res) => {
  res.status(201).json(createTerminalTicket(req.userId!, (req.body as { nodeId: string }).nodeId));
});
app.use(notFoundHandler);
app.use(errorHandler);

const isMainModule = process.argv[1] !== undefined &&
  import.meta.url === pathToFileURL(process.argv[1]).href;

if (isMainModule) {
  const port = Number(process.env.PORT ?? 3000);
  const server = app.listen(port, "127.0.0.1", () => {
    console.log(`Mininet-WEB API listening at http://127.0.0.1:${port}`);
  });
  attachTerminalServer(server);

  const shutdown = () => {
    server.close();
    stopRuntimeOnShutdown();
  };
  process.once("SIGINT", shutdown);
  process.once("SIGTERM", shutdown);
}

export default app;