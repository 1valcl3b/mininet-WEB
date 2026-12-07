# A API do Mininet-WEB em container. O Mininet e o agente root continuam no host:
# eles precisam do kernel, dos namespaces e do OVS da máquina. A API só conversa
# com o agente pelo socket Unix montado em /run/mininet-web (veja o compose.yaml).
#
# Um estágio só: o projeto roda TypeScript direto com o tsx, sem etapa de build.
# O `-slim` é Debian com glibc, para a qual o better-sqlite3 já distribui binário pronto.
FROM node:24-slim

# O agente confere o uid de quem conecta no socket (SO_PEERCRED) e só aceita o usuário
# que o iniciou. Por isso o processo da API roda com o mesmo UID/GID do seu usuário no host.
ARG APP_UID=1000
ARG APP_GID=1000

WORKDIR /app

# O manifesto antes do código: editar o TypeScript reaproveita o `npm ci` em cache.
COPY package.json package-lock.json ./

# `ci` instala exatamente as versões do lock. As devDependencies ficam: o CLI do Prisma,
# que aplica as migrações na partida, e o tsx são delas.
RUN npm ci

COPY prisma ./prisma
COPY prisma.config.ts ./

# Aqui o banco fica no volume montado em /app/data, e não em ./prisma (o que esconderia
# as migrações). Os segredos (JWT_SECRET) chegam do Compose em tempo de execução.
ENV DATABASE_URL="file:/app/data/db.sqlite"

# O client do Prisma é gerado a partir do schema, dentro de node_modules.
RUN npx prisma generate

COPY tsconfig.json ./
COPY src ./src

# Um volume nomeado nasce com o dono que o diretório tem na imagem: o processo precisa
# poder escrever o SQLite nele.
RUN mkdir -p /app/data && chown -R ${APP_UID}:${APP_GID} /app/data

# Sem root dentro do container. O cache do npm vai para /tmp, porque o UID pode não ter HOME.
ENV NPM_CONFIG_CACHE=/tmp/.npm
USER ${APP_UID}:${APP_GID}

# No container a API precisa escutar em todas as interfaces; quem limita o acesso
# é o `ports` do Compose, que publica só em 127.0.0.1 do host.
ENV HOST=0.0.0.0
EXPOSE 3000

# A migração roda na partida, não no build: o banco mora no volume, que pode estar
# vazio (primeira execução) ou atrasado (migração nova). `migrate deploy` só aplica o que falta.
CMD ["sh", "-c", "npx prisma migrate deploy && npx tsx src/index.ts"]
