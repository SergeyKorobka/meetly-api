import { asc } from "drizzle-orm";
import { Router } from "express";
import type { Db } from "../db/client.js";
import { categories } from "../db/schema.js";

export function categoriesRouter(db: Db): Router {
  const router = Router();

  router.get("/categories", (_req, res) => {
    res.json(
      db
        .select({ id: categories.id, name: categories.name })
        .from(categories)
        .orderBy(asc(categories.position))
        .all(),
    );
  });

  return router;
}
