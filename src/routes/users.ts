import { Router } from "express";
import createHttpError from "http-errors";
import type { Db } from "../db/client.js";
import { findSessionUser, readSessionToken } from "../lib/sessions.js";
import { UNAUTHORIZED_MESSAGE } from "../middleware/owner.js";

export function usersRouter(db: Db): Router {
  const router = Router();

  // Only the cookie: a Bearer token has an owner, but no user.
  router.get("/me", (req, res) => {
    const user = findSessionUser(db, readSessionToken(req));
    if (!user) {
      throw createHttpError(401, UNAUTHORIZED_MESSAGE);
    }
    const { id, email, createdAt, updatedAt } = user;
    res.json({ id, email, createdAt, updatedAt });
  });

  return router;
}
