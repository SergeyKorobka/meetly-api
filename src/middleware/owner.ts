import { eq } from "drizzle-orm";
import type { Request, RequestHandler, Response } from "express";
import createHttpError from "http-errors";
import type { Db } from "../db/client.js";
import { apiTokens } from "../db/schema.js";
import { findSessionUser, readSessionToken } from "../lib/sessions.js";

export const UNAUTHORIZED_MESSAGE = "Потрібна авторизація";

const BEARER = /^Bearer +(\S+)$/i;

function bearerOwnerId(db: Db, req: Request): string | undefined {
  const token = BEARER.exec(req.get("authorization") ?? "")?.[1];
  if (token === undefined) {
    return undefined;
  }
  return db
    .select({ ownerId: apiTokens.ownerId })
    .from(apiTokens)
    .where(eq(apiTokens.token, token))
    .get()?.ownerId;
}

/**
 * Resolves the owner of the request. A valid session cookie wins; an unknown or expired one is
 * not an error and falls through to the Bearer token. Without either the request is a guest's.
 */
export function resolveOwner(db: Db): RequestHandler {
  return (req, res, next) => {
    res.locals.ownerId =
      findSessionUser(db, readSessionToken(req))?.ownerId ?? bearerOwnerId(db, req);
    next();
  };
}

/** Use behind `resolveOwner`: a guest gets 401. */
export const requireOwner: RequestHandler = (_req, res, next) => {
  next(res.locals.ownerId === undefined ? createHttpError(401, UNAUTHORIZED_MESSAGE) : undefined);
};

/** The owner, or undefined for a guest. Use behind `resolveOwner`. */
export function getViewerId(res: Response): string | undefined {
  return res.locals.ownerId as string | undefined;
}

/** The owner. Use only behind `requireOwner`. */
export function getOwnerId(res: Response): string {
  return res.locals.ownerId as string;
}
