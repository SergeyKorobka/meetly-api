import { and, asc, count, desc, eq, isNull, or, sql, type SQL } from "drizzle-orm";
import type { Db } from "../db/client.js";
import { meetups, registrations } from "../db/schema.js";
import { MEETUP_SEED } from "../db/seedData.js";
import type { ListQuery } from "../schemas/meetups.js";
import { initialMeetupsShift } from "./dates.js";

/** An owner id, or undefined for a guest. */
export type Viewer = string | undefined;

type ReadDb = Pick<Db, "select">;

const FIRST_INITIAL_DATE = MEETUP_SEED.map((meetup) => meetup.date).sort()[0] as string;

/** The date to show: the initial meetups move ahead with the calendar, the others do not. */
function effectiveDate(): SQL<string> {
  const shift = `+${initialMeetupsShift(FIRST_INITIAL_DATE)} days`;
  return sql<string>`CASE WHEN ${meetups.ownerId} IS NULL THEN date(${meetups.date}, ${shift}) ELSE ${meetups.date} END`;
}

/** Tickets of the viewer's own registrations: other people's never change what the viewer sees. */
function viewerTickets(viewer: Viewer): SQL<number> {
  return viewer === undefined
    ? sql<number>`0`
    : sql<number>`(SELECT coalesce(sum(${registrations.tickets}), 0) FROM ${registrations} WHERE ${registrations.meetupId} = ${meetups.id} AND ${registrations.ownerId} = ${viewer})`;
}

/** The initial meetups and the viewer's own. */
export function visibleTo(viewer: Viewer): SQL | undefined {
  return viewer === undefined
    ? isNull(meetups.ownerId)
    : or(isNull(meetups.ownerId), eq(meetups.ownerId, viewer));
}

function selectMeetups(db: ReadDb, viewer: Viewer) {
  return db
    .select({
      id: meetups.id,
      ownerId: meetups.ownerId,
      title: meetups.title,
      description: meetups.description,
      category: meetups.categoryId,
      format: meetups.format,
      city: meetups.city,
      address: meetups.address,
      link: meetups.link,
      date: effectiveDate(),
      time: meetups.time,
      durationMin: meetups.durationMin,
      price: meetups.price,
      capacity: meetups.capacity,
      seatsLeft: sql<number>`${meetups.capacity} - ${meetups.seatsTaken} - ${viewerTickets(viewer)}`,
      speakerName: meetups.speakerName,
      speakerRole: meetups.speakerRole,
      speakerAvatar: meetups.speakerAvatar,
      coverImage: meetups.coverImage,
      tags: meetups.tags,
      createdAt: meetups.createdAt,
      updatedAt: meetups.updatedAt,
    })
    .from(meetups);
}

export type MeetupRow = NonNullable<ReturnType<typeof findMeetup>>;

export function findMeetup(db: ReadDb, viewer: Viewer, id: string) {
  return selectMeetups(db, viewer)
    .where(and(eq(meetups.id, id), visibleTo(viewer)))
    .get();
}

/** The response object. */
export function toMeetup(row: MeetupRow, viewer: Viewer, imagesBaseUrl: string) {
  const { ownerId, speakerName, speakerRole, speakerAvatar, coverImage, ...rest } = row;
  const { tags, createdAt, updatedAt, ...fields } = rest;
  return {
    ...fields,
    speaker: {
      name: speakerName,
      role: speakerRole,
      avatar: speakerAvatar === null ? null : `${imagesBaseUrl}/${speakerAvatar}`,
    },
    coverImage: `${imagesBaseUrl}/${coverImage}`,
    tags,
    createdAt,
    updatedAt,
    isOwn: ownerId !== null && ownerId === viewer,
  };
}

/** A LIKE pattern that matches `text` literally, for use with `ESCAPE '\\'`. */
function containsPattern(text: string): string {
  return `%${text.replace(/[\\%_]/g, "\\$&")}%`;
}

/** One page of the meetups that match `scope` and the query. */
export function listMeetups(
  db: Db,
  viewer: Viewer,
  scope: SQL | undefined,
  query: ListQuery,
  imagesBaseUrl: string,
) {
  const where = and(
    scope,
    query.category === undefined ? undefined : eq(meetups.categoryId, query.category),
    query.format === undefined ? undefined : eq(meetups.format, query.format),
    query.search === undefined
      ? undefined
      : sql`${meetups.titleLower} LIKE ${containsPattern(query.search.toLowerCase())} ESCAPE '\\'`,
  );
  const date = effectiveDate();
  const order = {
    date: [asc(date), asc(meetups.time)],
    "-date": [desc(date), desc(meetups.time)],
    price: [asc(meetups.price)],
    "-price": [desc(meetups.price)],
  }[query.sort];

  const totalItems = db.select({ value: count() }).from(meetups).where(where).get()?.value ?? 0;
  const rows = selectMeetups(db, viewer)
    .where(where)
    .orderBy(...order, asc(meetups.id))
    .limit(query.perPage)
    .offset((query.page - 1) * query.perPage)
    .all();

  return {
    meetups: rows.map((row) => toMeetup(row, viewer, imagesBaseUrl)),
    page: query.page,
    perPage: query.perPage,
    totalItems,
    totalPages: Math.ceil(totalItems / query.perPage),
  };
}
