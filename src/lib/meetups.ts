import { and, asc, count, eq, isNull, or, sql, type SQL } from "drizzle-orm";
import type { Db } from "../db/client.js";
import { meetups } from "../db/schema.js";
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

/** The initial meetups and the viewer's own. */
export function visibleTo(viewer: Viewer): SQL | undefined {
  return viewer === undefined
    ? isNull(meetups.ownerId)
    : or(isNull(meetups.ownerId), eq(meetups.ownerId, viewer));
}

function selectMeetups(db: ReadDb) {
  return db
    .select({
      id: meetups.id,
      ownerId: meetups.ownerId,
      title: meetups.title,
      description: meetups.description,
      category: meetups.categoryId,
      date: effectiveDate(),
      city: meetups.city,
      coverImage: meetups.coverImage,
    })
    .from(meetups);
}

export type MeetupRow = NonNullable<ReturnType<typeof findMeetup>>;

export function findMeetup(db: ReadDb, viewer: Viewer, id: string) {
  return selectMeetups(db)
    .where(and(eq(meetups.id, id), visibleTo(viewer)))
    .get();
}

/** The response object. */
export function toMeetup(row: MeetupRow, viewer: Viewer, imagesBaseUrl: string) {
  const { ownerId, coverImage, ...fields } = row;
  return {
    ...fields,
    coverImage: `${imagesBaseUrl}/${coverImage}`,
    isOwn: ownerId !== null && ownerId === viewer,
  };
}

/** A LIKE pattern that matches `text` literally, for use with `ESCAPE '\\'`. */
function containsPattern(text: string): string {
  return `%${text.replace(/[\\%_]/g, "\\$&")}%`;
}

/** One page of the meetups the viewer can see, the nearest first. */
export function listMeetups(db: Db, viewer: Viewer, query: ListQuery, imagesBaseUrl: string) {
  const where = and(
    visibleTo(viewer),
    query.category === undefined ? undefined : eq(meetups.categoryId, query.category),
    query.search === undefined
      ? undefined
      : sql`${meetups.titleLower} LIKE ${containsPattern(query.search.toLowerCase())} ESCAPE '\\'`,
  );
  const totalItems = db.select({ value: count() }).from(meetups).where(where).get()?.value ?? 0;
  const rows = selectMeetups(db)
    .where(where)
    .orderBy(asc(effectiveDate()), asc(meetups.id))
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
