# Mininet-WEB API

API REST local em TypeScript, Express 5 e Prisma/SQLite. A estrutura separa `routes`, `controllers`, `models`, `middlewares`, `schemas`, `services`, `utils` e testes.

## Configuração

```sh
cp .env.example .env
npm install
npm run db:deploy
npm run dev
```

O servidor escuta apenas em `127.0.0.1`. Configure `JWT_SECRET` no `.env` com um valor aleatório de pelo menos 32 caracteres. O banco de desenvolvimento fica em `prisma/dev.db`.

## Endpoints

| Método | Endpoint | Acesso | Finalidade |
| --- | --- | --- | --- |
| `POST` | `/api/users` | Público | Cadastro com username e senha; emite JWT |
| `POST` | `/api/signin` | Público | Login |
| `GET` | `/api/users/me` | JWT | Usuário da sessão |
| `GET`, `POST` | `/api/projects` | JWT | Listar e criar projetos próprios |
| `GET`, `PUT`, `DELETE` | `/api/projects/:id` | JWT | Consultar, atualizar e remover projeto |
| `GET` | `/api/projects/:id/history` | JWT | Revisões da topologia |
| `POST` | `/api/projects/:id/start` | JWT | Iniciar a topologia salva no Mininet local |
| `POST` | `/api/projects/:id/stop` | JWT | Parar a topologia do projeto em execução |
| `GET` | `/api/logs` | JWT | Logs de auditoria do usuário |
| `GET` | `/api/components` | Público | Catálogo de componentes do editor |

O cadastro e o login usam somente `username` e senha. Usernames são normalizados para minúsculas. Na migration do esquema antigo, o username é derivado da parte local do e-mail; em caso de colisão, é acrescentado o identificador do usuário. O endereço de e-mail e o nome pessoal não permanecem no banco. Senhas são armazenadas com bcrypt; tokens JWT protegem as rotas privadas. Projetos pertencem ao usuário que os criou. Cada alteração de topologia cria uma revisão e operações relevantes geram logs de auditoria.

## Comandos

```sh
npm run typecheck
npm test
npm run build
npm start
```

`npm run db:migrate -- --name nome_da_migration` cria uma migration durante o desenvolvimento. `npm run db:deploy` aplica as migrations existentes. Testes usam `prisma/test.db` e `.env.test`.