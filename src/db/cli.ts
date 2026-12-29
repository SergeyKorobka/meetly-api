import { loadConfig } from "../config.js";
import { openDatabase } from "./client.js";
import { runMigrations } from "./migrate.js";
import { seedInitialData } from "./seed.js";

const command = process.argv[2];
if (command !== "migrate" && command !== "seed") {
  console.error("Usage: cli.ts <migrate|seed>");
  process.exit(1);
}

const config = loadConfig();
const { db, close } = openDatabase(config.DATABASE_PATH);
try {
  if (command === "migrate") {
    runMigrations(db);
    console.log(`Migrated ${config.DATABASE_PATH}`);
  } else {
    seedInitialData(db);
    console.log(`Seeded categories and meetups in ${config.DATABASE_PATH}`);
  }
} finally {
  close();
}
