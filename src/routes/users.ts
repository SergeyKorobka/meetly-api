import { desc, eq } from "drizzle-orm";
import { Router, type Response } from "express";
import createHttpError from "http-errors";
import type { Db } from "../db/client.js";
import { meetups, registrations } from "../db/schema.js";
import { findMeetup, listMeetups, toMeetup } from "../lib/meetups.js";
import { findSessionUser, readSessionToken } from "../lib/sessions.js";
import { UNAUTHORIZED_MESSAGE } from "../middleware/owner.js";
import { parseListQuery } from "./meetups.js";

type SessionUser = NonNullable<ReturnType<typeof findSessionUser>>;

export function usersRouter(db: Db, { imagesBaseUrl }: { imagesBaseUrl: string }): Router {
  const router = Router();
  const getUser = (res: Response) => res.locals.user as SessionUser;

  // Only the cookie: a Bearer token has an owner, but no user.
  router.use((req, res, next) => {
    const user = findSessionUser(db, readSessionToken(req));
    if (!user) {
      throw createHttpError(401, UNAUTHORIZED_MESSAGE);
    }
    res.locals.user = user;
    next();
  });

  router.get("/", (_req, res) => {
    const { id, email, createdAt, updatedAt } = getUser(res);
    res.json({ id, email, createdAt, updatedAt });
  });

  router.get("/meetups", (req, res) => {
    const { ownerId } = getUser(res);
    const scope = eq(meetups.ownerId, ownerId);
    res.json(listMeetups(db, ownerId, scope, parseListQuery(req), imagesBaseUrl));
  });

  router.get("/registrations", (_req, res) => {
    const { ownerId } = getUser(res);
    const rows = db
      .select({
        id: registrations.id,
        meetupId: registrations.meetupId,
        name: registrations.name,
        email: registrations.email,
        tickets: registrations.tickets,
        createdAt: registrations.createdAt,
      })
      .from(registrations)
      .where(eq(registrations.ownerId, ownerId))
      .orderBy(desc(registrations.createdAt), desc(registrations.id))
      .all();
    res.json(
      rows.flatMap((registration) => {
        const meetup = findMeetup(db, ownerId, registration.meetupId);
        return meetup
          ? [{ ...registration, meetup: toMeetup(meetup, ownerId, imagesBaseUrl) }]
          : [];
      }),
    );
  });

  return router;
}
