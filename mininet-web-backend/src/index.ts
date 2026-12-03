import { pathToFileURL } from "node:url";

import express from "express";
import morgan from "morgan";
import swaggerUi from "swagger-ui-express";

import { listComponents } from "./controllers/components.controller.js";
import swaggerSpec from "./docs/swagger.js";
import { errorHandler, notFoundHandler } from "./middlewares/errorHandlers.js";
import { corsMiddleware } from "./middlewares/cors.js";
import { isAuthenticated } from "./middlewares/isAuthenticated.js";
import authRoutes from "./routes/auth.routes.js";
import logsRoutes from "./routes/logs.routes.js";
import projectsRoutes from "./routes/projects.routes.js";
import usersRoutes from "./routes/users.routes.js";
import { getRuntimeStatus, stopRuntimeOnShutdown } from "./services/topologyRuntime.js";

const app = express();

app.disable("x-powered-by");
if (process.env.NODE_ENV !== "test") app.use(morgan("dev"));
app.use(corsMiddleware);
app.use(express.json({ limit: "1mb" }));

app.get("/api/health", (_req, res) => res.json({ status: "ok" }));
app.get("/api/components", listComponents);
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
app.use(notFoundHandler);
app.use(errorHandler);

const isMainModule = process.argv[1] !== undefined &&
  import.meta.url === pathToFileURL(process.argv[1]).href;

if (isMainModule) {
  const port = Number(process.env.PORT ?? 3000);
  const server = app.listen(port, "127.0.0.1", () => {
    console.log(`Mininet-WEB API listening at http://127.0.0.1:${port}`);
  });

  const shutdown = () => {
    server.close();
    stopRuntimeOnShutdown();
  };
  process.once("SIGINT", shutdown);
  process.once("SIGTERM", shutdown);
}

export default app;