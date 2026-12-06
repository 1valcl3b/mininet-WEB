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
    "/topology/plan": {
      post: {
        summary: "Plano de endereçamento (redes, IPs, rotas) e topo.py de uma topologia",
        description: "Corpo: a topologia { version, nodes, links }. Não salva nada.",
      },
    },
    "/runtime/status": { get: { summary: "Estado da rede em execução e nós provisionados", security: [{ bearerAuth: [] }] } },
    "/runtime/terminals": {
      post: {
        summary: "Ticket de uso único (30 s) para abrir o terminal de um nó",
        description: "Corpo: { nodeId }. Depois conecte em ws://127.0.0.1:3000/api/runtime/terminal?ticket=...",
        security: [{ bearerAuth: [] }],
      },
    },
    "/runtime/pingall": {
      post: {
        summary: "Pingall na rede em execução",
        description: "Cada dispositivo com IP (hosts, roteadores, NAT) pinga todos os outros. Retorna o resultado por dispositivo.",
        security: [{ bearerAuth: [] }],
      },
    },
    "/logs": { get: { summary: "Listar log de auditoria", security: [{ bearerAuth: [] }] } },
  },
};

export default swaggerSpec;