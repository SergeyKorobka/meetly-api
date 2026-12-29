import { cpSync } from "node:fs";

// tsc copies only TypeScript output; the server reads the migrations from dist/ at startup.
cpSync("src/db/migrations", "dist/db/migrations", { recursive: true });
