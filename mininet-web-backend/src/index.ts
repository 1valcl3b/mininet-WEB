import { pathToFileURL } from "node:url";

import express from "express";
import morgan from "morgan";
import swaggerUi from "swagger-ui-express";

import swaggerSpec from "@/docs/swagger.ts";
import { attachTerminalServer } from "@/lib/terminalSocket.ts";
import { corsMiddleware } from "@/middlewares/cors.ts";
import { errorHandler, notFoundHandler } from "@/middlewares/errorHandlers.ts";
import authRoutes from "@/routes/auth.routes.ts";
import logRoutes from "@/routes/logs.routes.ts";
import projectRoutes from "@/routes/projects.routes.ts";
import runtimeRoutes from "@/routes/runtime.routes.ts";
import systemRoutes from "@/routes/system.routes.ts";
import topologyRoutes from "@/routes/topology.routes.ts";
import userRoutes from "@/routes/users.routes.ts";
import { stopRuntimeOnShutdown } from "@/services/topologyRuntime.ts";

const app = express();

app.disable("x-powered-by");
if (process.env.NODE_ENV !== "test") {
  // O frontend consulta o status a cada segundo; logar isso esconde o que importa.
  app.use(morgan("dev", { skip: (req) => req.method === "GET" && req.originalUrl === "/api/runtime/status" }));
}
app.use(corsMiddleware);
app.use(express.json({ limit: "1mb" }));

/** A especificação crua, para importar em outras ferramentas (Insomnia, Postman). */
app.get("/api/docs.json", (_req, res) => {
  res.json(swaggerSpec);
});

/** A documentação interativa. `persistAuthorization` mantém o token entre recarregamentos. */
app.use("/api/docs", swaggerUi.serve, swaggerUi.setup(swaggerSpec, {
  customSiteTitle: "Mininet-WEB API",
  swaggerOptions: { persistAuthorization: true },
}));

app.use("/api", systemRoutes);
app.use("/api", topologyRoutes);
app.use("/api", userRoutes);
app.use("/api", authRoutes);
app.use("/api", projectRoutes);
app.use("/api", runtimeRoutes);
app.use("/api", logRoutes);

app.use(notFoundHandler);

app.use(errorHandler);

const isMainModule = process.argv[1] !== undefined &&
  import.meta.url === pathToFileURL(process.argv[1]).href;

if (isMainModule) {
  const port = Number(process.env.PORT ?? 3000);
  // Fora de container, só a própria máquina acessa a API (ela comanda o agente root).
  // No container é preciso 0.0.0.0, e o compose publica a porta só em 127.0.0.1 do host.
  const host = process.env.HOST ?? "127.0.0.1";
  const server = app.listen(port, host, () => {
    console.log(`Mininet-WEB API listening at http://${host}:${port}`);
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