import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { Router } from "express";
import type { Db } from "../db/client.js";
import { apiTokens, owners } from "../db/schema.js";
import { generateToken } from "../lib/tokens.js";
import { createTokenBodySchema } from "../schemas/tokens.js";

function findOrCreateToken(db: Db, email: string): { token: string; created: boolean } {
  return db.transaction((tx) => {
    const existing = tx.select().from(apiTokens).where(eq(apiTokens.email, email)).get();
    if (existing) {
      return { token: existing.token, created: false };
    }
    const createdAt = new Date().toISOString();
    const ownerId = randomUUID();
    const token = generateToken();
    tx.insert(owners).values({ id: ownerId, createdAt }).run();
    tx.insert(apiTokens).values({ id: randomUUID(), token, email, ownerId, createdAt }).run();
    return { token, created: true };
  });
}

export function tokensRouter(db: Db): Router {
  const router = Router();

  router.post("/tokens", (req, res) => {
    // No body or a non-JSON content type: report the missing fields, not the missing body.
    const { email } = createTokenBodySchema.parse(req.body ?? {});
    const { token, created } = findOrCreateToken(db, email);
    res.status(created ? 201 : 200).json({ token });
  });

  return router;
}
