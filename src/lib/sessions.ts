import { createHash, randomUUID } from "node:crypto";
import { and, eq, gt, lt } from "drizzle-orm";
import type { Request } from "express";
import type { Db } from "../db/client.js";
import { sessions, users } from "../db/schema.js";
import { generateToken } from "./tokens.js";

export const SESSION_COOKIE = "session";
export const SESSION_MAX_AGE_MS = 30 * 24 * 60 * 60 * 1000;

/** The database holds only this hash, so a leaked database file gives no working sessions. */
function hashSessionToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

/**
 * Creates a session and returns the token for the cookie. Every sign-in comes here, so this is
 * also where expired sessions are deleted.
 */
export function createSession(
  tx: Pick<Db, "insert" | "delete">,
  userId: string,
  now: Date,
): string {
  tx.delete(sessions).where(lt(sessions.expiresAt, now.toISOString())).run();
  const token = generateToken();
  tx.insert(sessions)
    .values({
      id: randomUUID(),
      token: hashSessionToken(token),
      userId,
      expiresAt: new Date(now.getTime() + SESSION_MAX_AGE_MS).toISOString(),
      createdAt: now.toISOString(),
    })
    .run();
  return token;
}

/** The `session` cookie. cookie-parser turns a `j:` value into an object, which is never a token. */
export function readSessionToken(req: Request): string | undefined {
  const value: unknown = req.cookies?.[SESSION_COOKIE];
  return typeof value === "string" ? value : undefined;
}

/** The user of a session that exists and has not expired. */
export function findSessionUser(db: Db, token: string | undefined, now: Date = new Date()) {
  if (token === undefined) {
    return undefined;
  }
  return db
    .select({
      id: users.id,
      email: users.email,
      ownerId: users.ownerId,
      createdAt: users.createdAt,
      updatedAt: users.updatedAt,
    })
    .from(sessions)
    .innerJoin(users, eq(sessions.userId, users.id))
    .where(
      and(eq(sessions.token, hashSessionToken(token)), gt(sessions.expiresAt, now.toISOString())),
    )
    .get();
}

export function deleteSession(db: Db, token: string): void {
  db.delete(sessions)
    .where(eq(sessions.token, hashSessionToken(token)))
    .run();
}
