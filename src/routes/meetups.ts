import { randomUUID } from "node:crypto";
import { and, count, eq } from "drizzle-orm";
import { Router, type Request } from "express";
import createHttpError from "http-errors";
import type { Db } from "../db/client.js";
import { categories, meetups } from "../db/schema.js";
import { findMeetup, listMeetups, toMeetup, visibleTo, type Viewer } from "../lib/meetups.js";
import { getOwnerId, getViewerId, requireOwner } from "../middleware/owner.js";
import {
  createMeetupBodySchema,
  listQuery,
  REPEATED_PARAMETER_MESSAGE,
} from "../schemas/meetups.js";

export const MEETUP_LIMIT = 100;
const DEFAULT_COVER = "covers/default.webp";

/** Checks the query of a list. A repeated parameter arrives as an array. */
function parseListQuery(req: Request) {
  if (Object.values(req.query).some(Array.isArray)) {
    throw createHttpError(400, REPEATED_PARAMETER_MESSAGE);
  }
  return listQuery.parse(req.query);
}

export function meetupsRouter(db: Db, { imagesBaseUrl }: { imagesBaseUrl: string }): Router {
  const router = Router();
  const meetupBody = createMeetupBodySchema(
    (id) =>
      db.select({ id: categories.id }).from(categories).where(eq(categories.id, id)).get() !==
      undefined,
  );

  const getMeetup = (viewer: Viewer, id: string) => {
    const row = findMeetup(db, viewer, id);
    if (!row) {
      throw createHttpError(404, "Мітап не знайдено");
    }
    return row;
  };

  /** The viewer sees either the initial meetups, which nobody can delete, or their own. */
  const getOwnMeetup = (ownerId: string, id: string) => {
    const row = getMeetup(ownerId, id);
    if (row.ownerId !== ownerId) {
      throw createHttpError(403, "Видаляти можна лише власні мітапи");
    }
    return row;
  };

  const assertTitleIsFree = (ownerId: string, title: string) => {
    const taken = db
      .select({ id: meetups.id })
      .from(meetups)
      .where(and(eq(meetups.titleLower, title.toLowerCase()), visibleTo(ownerId)))
      .get();
    if (taken) {
      throw createHttpError(409, "Мітап з такою назвою вже існує");
    }
  };

  router.get("/", (req, res) => {
    const viewer = getViewerId(res);
    res.json(listMeetups(db, viewer, parseListQuery(req), imagesBaseUrl));
  });

  router.get("/:id", (req, res) => {
    const viewer = getViewerId(res);
    res.json(toMeetup(getMeetup(viewer, req.params.id), viewer, imagesBaseUrl));
  });

  // better-sqlite3 is synchronous: no other request can run between the checks and the write.
  router.post("/", requireOwner, (req, res) => {
    const ownerId = getOwnerId(res);
    const { category, ...body } = meetupBody.parse(req.body ?? {});
    assertTitleIsFree(ownerId, body.title);
    const own = db
      .select({ value: count() })
      .from(meetups)
      .where(eq(meetups.ownerId, ownerId))
      .get();
    if ((own?.value ?? 0) >= MEETUP_LIMIT) {
      throw createHttpError(409, `Можна створити не більше ${MEETUP_LIMIT} мітапів`);
    }
    const id = randomUUID();
    db.insert(meetups)
      .values({
        id,
        ownerId,
        ...body,
        titleLower: body.title.toLowerCase(),
        categoryId: category,
        coverImage: DEFAULT_COVER,
      })
      .run();
    res.status(201).json(toMeetup(getMeetup(ownerId, id), ownerId, imagesBaseUrl));
  });

  router.delete("/:id", requireOwner, (req: Request<{ id: string }>, res) => {
    const { id } = getOwnMeetup(getOwnerId(res), req.params.id);
    db.delete(meetups).where(eq(meetups.id, id)).run();
    res.status(204).end();
  });

  return router;
}
