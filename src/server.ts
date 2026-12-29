import { createApp } from "./app.js";
import { loadConfig } from "./config.js";
import { openDatabase } from "./db/client.js";
import { runMigrations } from "./db/migrate.js";
import { seedInitialData } from "./db/seed.js";

const config = loadConfig();
const { db, close } = openDatabase(config.DATABASE_PATH);
runMigrations(db);
seedInitialData(db);

const app = createApp({
  db,
  imagesBaseUrl: config.IMAGES_BASE_URL,
  secureCookies: config.NODE_ENV === "production",
});

const server = app.listen(config.PORT, config.HOST, (err?: Error) => {
  // Express 5 also calls this when listen fails, for example with a busy port.
  if (err) throw err;
  console.log(`Meetly API: http://localhost:${config.PORT} (${config.NODE_ENV})`);
  console.log(`Swagger:    http://localhost:${config.PORT}/docs`);
});

function shutdown(): void {
  server.close(() => {
    close();
    process.exit(0);
  });
}

process.once("SIGTERM", shutdown);
process.once("SIGINT", shutdown);
