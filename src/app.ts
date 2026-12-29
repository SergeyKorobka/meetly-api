import { fileURLToPath } from "node:url";
import cookieParser from "cookie-parser";
import express, { type Express } from "express";
import swaggerUi from "swagger-ui-express";
import type { Db } from "./db/client.js";
import { cors } from "./middleware/cors.js";
import { errorHandler, notFoundHandler } from "./middleware/errors.js";
import { resolveOwner } from "./middleware/owner.js";
import { createRateLimits } from "./middleware/rateLimits.js";
import { openApiDocument } from "./openapi.js";
import { authRouter } from "./routes/auth.js";
import { categoriesRouter } from "./routes/categories.js";
import { healthRouter } from "./routes/health.js";
import { meetupsRouter } from "./routes/meetups.js";
import { tokensRouter } from "./routes/tokens.js";
import { usersRouter } from "./routes/users.js";

// `src/` and `dist/` are both one level below the project root.
const imagesFolder = fileURLToPath(new URL("../public/images", import.meta.url));

export type AppDeps = {
  db: Db;
  /** The base URL of the images in responses, without a trailing slash. */
  imagesBaseUrl: string;
  /** Sets `Secure` on the session cookie: true when NODE_ENV=production. */
  secureCookies?: boolean;
  /** On by default. Tests turn it off, because they send many requests from one IP. */
  rateLimits?: boolean;
};

export function createApp({
  db,
  imagesBaseUrl,
  secureCookies = false,
  rateLimits = true,
}: AppDeps): Express {
  const app = express();
  app.disable("x-powered-by");
  // Behind a reverse proxy the client IP is the last address in X-Forwarded-For.
  app.set("trust proxy", 1);
  app.use(cors);
  if (rateLimits) {
    const limits = createRateLimits();
    app.post("/tokens", limits.tokens);
    app.post("/auth/register", limits.register);
    app.post("/auth/login", limits.login);
  }
  app.use("/images", express.static(imagesFolder, { index: false, maxAge: "1y", immutable: true }));
  app.use(express.json());
  app.use(cookieParser());
  app.get("/openapi.json", (_req, res) => {
    res.json(openApiDocument);
  });
  // `setup` answers everything it sees, so it gets only /docs: other paths stay a normal 404.
  app.use("/docs", swaggerUi.serve);
  app.get("/docs", swaggerUi.setup(openApiDocument));
  app.use(healthRouter);
  app.use(categoriesRouter(db));
  app.use(tokensRouter(db));
  app.use(authRouter(db, { secureCookies }));
  app.use("/users/me", usersRouter(db, { imagesBaseUrl }));
  app.use("/meetups", resolveOwner(db), meetupsRouter(db, { imagesBaseUrl }));
  app.use(notFoundHandler);
  app.use(errorHandler);
  return app;
}
