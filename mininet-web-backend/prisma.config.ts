import { defineConfig } from "prisma/config";

try {
  process.loadEnvFile(process.env.NODE_ENV === "test" ? ".env.test" : ".env");
} catch {
  // The environment may be provided by the process manager instead.
}

export default defineConfig({
  schema: "prisma/schema.prisma",
  migrations: {
    path: "prisma/migrations",
    seed: "tsx --env-file=.env src/database/seed.ts",
  },
  datasource: { url: process.env.DATABASE_URL ?? "file:./prisma/dev.db" },
});