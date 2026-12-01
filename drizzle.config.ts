import { defineConfig } from "drizzle-kit";

// Used only by `npm run db:generate` to write migration files into drizzle/.
// The app applies them itself at start (lib/db/client.ts).
export default defineConfig({
  dialect: "sqlite",
  schema: "./lib/db/schema.ts",
  out: "./drizzle",
});
