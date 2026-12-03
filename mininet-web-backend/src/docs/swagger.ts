const swaggerSpec = {
  openapi: "3.0.3",
  info: {
    title: "Mininet-WEB API",
    version: "1.0.0",
    description: "API local para usuários, projetos e topologias Mininet.",
  },
  servers: [{ url: "http://127.0.0.1:3000/api", description: "Servidor local" }],
  components: {
    securitySchemes: {
      bearerAuth: { type: "http", scheme: "bearer", bearerFormat: "JWT" },
    },
  },
  paths: {
    "/users": { post: { summary: "Criar usuário" } },
    "/signin": { post: { summary: "Entrar" } },
    "/users/me": { get: { summary: "Usuário autenticado", security: [{ bearerAuth: [] }] } },
    "/projects": {
      get: { summary: "Listar projetos próprios", security: [{ bearerAuth: [] }] },
      post: { summary: "Criar projeto", security: [{ bearerAuth: [] }] },
    },
    "/projects/{id}": {
      get: { summary: "Consultar projeto", security: [{ bearerAuth: [] }] },
      put: { summary: "Atualizar projeto e salvar revisão", security: [{ bearerAuth: [] }] },
      delete: { summary: "Remover projeto", security: [{ bearerAuth: [] }] },
    },
    "/projects/{id}/history": { get: { summary: "Histórico de configurações", security: [{ bearerAuth: [] }] } },
    "/projects/{id}/start": { post: { summary: "Iniciar topologia local", security: [{ bearerAuth: [] }] } },
    "/projects/{id}/stop": { post: { summary: "Parar topologia local", security: [{ bearerAuth: [] }] } },
    "/logs": { get: { summary: "Listar log de auditoria", security: [{ bearerAuth: [] }] } },
  },
};

export default swaggerSpec;