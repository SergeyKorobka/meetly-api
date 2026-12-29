import { randomUUID } from "node:crypto";
import { and, count, eq, ne } from "drizzle-orm";
import { Router, type Request } from "express";
import createHttpError from "http-errors";
import type { Db } from "../db/client.js";
import { categories, meetups, registrations } from "../db/schema.js";
import { todayInKyiv } from "../lib/dates.js";
import {
  findMeetup,
  listMeetups,
  toMeetup,
  visibleTo,
  type MeetupRow,
  type Viewer,
} from "../lib/meetups.js";
import { fieldError } from "../middleware/errors.js";
import { getOwnerId, getViewerId, requireOwner } from "../middleware/owner.js";
import { createMeetupSchemas, listQuery, REPEATED_PARAMETER_MESSAGE } from "../schemas/meetups.js";
import { registrationBodySchema } from "../schemas/registrations.js";

export const MEETUP_LIMIT = 100;
const DEFAULT_COVER = "covers/default.webp";

/** Checks the query of a list. A repeated parameter arrives as an array. */
export function parseListQuery(req: Request) {
  if (Object.values(req.query).some(Array.isArray)) {
    throw createHttpError(400, REPEATED_PARAMETER_MESSAGE);
  }
  return listQuery.parse(req.query);
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** The fields of a meetup in the shape of the request body. */
function toBody(row: MeetupRow) {
  return {
    title: row.title,
    description: row.description,
    category: row.category,
    format: row.format,
    city: row.city,
    address: row.address,
    link: row.link,
    date: row.date,
    time: row.time,
    durationMin: row.durationMin,
    price: row.price,
    capacity: row.capacity,
    speaker: { name: row.speakerName, role: row.speakerRole },
    tags: row.tags,
  };
}

export function meetupsRouter(db: Db, { imagesBaseUrl }: { imagesBaseUrl: string }): Router {
  const router = Router();
  const { body: meetupBody } = createMeetupSchemas(
    (id) =>
      db.select({ id: categories.id }).from(categories).where(eq(categories.id, id)).get() !==
      undefined,
  );

  type MeetupBody = ReturnType<typeof meetupBody.parse>;

  const toColumns = ({ category, speaker, ...rest }: MeetupBody) => ({
    ...rest,
    titleLower: rest.title.toLowerCase(),
    categoryId: category,
    speakerName: speaker.name,
    speakerRole: speaker.role,
  });

  const getMeetup = (viewer: Viewer, id: string) => {
    const row = findMeetup(db, viewer, id);
    if (!row) {
      throw createHttpError(404, "Мітап не знайдено");
    }
    return row;
  };

  /** The viewer sees either the initial meetups, which nobody can change, or their own. */
  const getOwnMeetup = (ownerId: string, id: string) => {
    const row = getMeetup(ownerId, id);
    if (row.ownerId !== ownerId) {
      throw createHttpError(403, "Змінювати можна лише власні мітапи");
    }
    return row;
  };

  const assertTitleIsFree = (ownerId: string, title: string, exceptId?: string) => {
    const taken = db
      .select({ id: meetups.id })
      .from(meetups)
      .where(
        and(
          eq(meetups.titleLower, title.toLowerCase()),
          visibleTo(ownerId),
          exceptId === undefined ? undefined : ne(meetups.id, exceptId),
        ),
      )
      .get();
    if (taken) {
      throw createHttpError(409, "Мітап з такою назвою вже існує");
    }
  };

  router.get("/", (req, res) => {
    const viewer = getViewerId(res);
    res.json(listMeetups(db, viewer, visibleTo(viewer), parseListQuery(req), imagesBaseUrl));
  });

  router.get("/:id", (req, res) => {
    const viewer = getViewerId(res);
    res.json(toMeetup(getMeetup(viewer, req.params.id), viewer, imagesBaseUrl));
  });

  // better-sqlite3 is synchronous: no other request can run between the checks and the write.
  router.post("/", requireOwner, (req, res) => {
    const ownerId = getOwnerId(res);
    const body = meetupBody.parse(req.body ?? {});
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
    const now = new Date().toISOString();
    db.insert(meetups)
      .values({
        id,
        ownerId,
        ...toColumns(body),
        coverImage: DEFAULT_COVER,
        createdAt: now,
        updatedAt: now,
      })
      .run();
    res.status(201).json(toMeetup(getMeetup(ownerId, id), ownerId, imagesBaseUrl));
  });

  router.patch("/:id", requireOwner, (req: Request<{ id: string }>, res) => {
    const ownerId = getOwnerId(res);
    const current = getOwnMeetup(ownerId, req.params.id);
    const patch: unknown = req.body ?? {};
    if (!isObject(patch)) {
      throw createHttpError(400, "Тіло запиту має бути JSON-обʼєктом");
    }
    if (Object.keys(patch).length === 0) {
      throw createHttpError(400, "Передайте хоча б одне поле");
    }
    // The result is checked as a whole, because some rules depend on two fields.
    const before = toBody(current);
    const body = meetupBody.parse({
      ...before,
      ...patch,
      ...(isObject(patch.speaker) ? { speaker: { ...before.speaker, ...patch.speaker } } : {}),
    });
    if (body.capacity < current.capacity - current.seatsLeft) {
      throw fieldError("capacity", "Місць не може бути менше, ніж уже зареєстровано");
    }
    assertTitleIsFree(ownerId, body.title, current.id);
    db.update(meetups)
      .set({ ...toColumns(body), updatedAt: new Date().toISOString() })
      .where(eq(meetups.id, current.id))
      .run();
    res.json(toMeetup(getMeetup(ownerId, current.id), ownerId, imagesBaseUrl));
  });

  router.delete("/:id", requireOwner, (req: Request<{ id: string }>, res) => {
    const { id } = getOwnMeetup(getOwnerId(res), req.params.id);
    // The registrations go with it (ON DELETE CASCADE).
    db.delete(meetups).where(eq(meetups.id, id)).run();
    res.status(204).end();
  });

  router.post("/:id/registrations", (req, res) => {
    const viewer = getViewerId(res);
    const meetup = getMeetup(viewer, req.params.id);
    const body = registrationBodySchema.parse(req.body ?? {});
    if (meetup.date < todayInKyiv()) {
      throw createHttpError(409, "Цей мітап уже відбувся");
    }
    if (meetup.seatsLeft <= 0) {
      throw createHttpError(409, "Місць немає");
    }
    if (body.tickets > meetup.seatsLeft) {
      throw createHttpError(409, `Залишилось лише ${meetup.seatsLeft} місць`);
    }
    const registration = {
      id: randomUUID(),
      meetupId: meetup.id,
      ...body,
      createdAt: new Date().toISOString(),
    };
    // A guest gets the same answer, but there is nobody to store the registration for.
    if (viewer !== undefined) {
      db.insert(registrations)
        .values({ ...registration, ownerId: viewer })
        .run();
    }
    res.status(201).json({ registration, seatsLeft: meetup.seatsLeft - body.tickets });
  });

  return router;
}
