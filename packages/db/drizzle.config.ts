import { defineConfig } from "drizzle-kit";

// `drizzle-kit generate` only diffs the schema against committed migrations;
// it never connects to a database, so no DATABASE_URL is needed here.
export default defineConfig({
  dialect: "postgresql",
  schema: "./src/schema.ts",
  out: "./migrations",
  casing: "snake_case",
});
