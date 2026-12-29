import { randomUUID } from "node:crypto";
import bcrypt from "bcrypt";
import { eq } from "drizzle-orm";
import { Router, type CookieOptions, type Response } from "express";
import createHttpError from "http-errors";
import type { Db } from "../db/client.js";
import { owners, users } from "../db/schema.js";
import {
  createSession,
  deleteSession,
  readSessionToken,
  SESSION_COOKIE,
  SESSION_MAX_AGE_MS,
} from "../lib/sessions.js";
import { fitsBcrypt, loginBodySchema, registerBodySchema } from "../schemas/auth.js";

export const SALT_ROUNDS = 10;

// A bcrypt hash of a random value nobody knows. Login compares against it for an unknown email,
// so the response time does not show which emails exist. The cost must equal SALT_ROUNDS.
export const DUMMY_PASSWORD_HASH = "$2b$10$K0meeKL8LYUXZ2Fka/owqeVWsaQjtreu5nCC.7ajx5MI0eqWeZxMe";

function emailTaken() {
  return createHttpError(409, "Цей email уже зареєстровано");
}

function publicUser(user: { id: string; email: string; createdAt: string; updatedAt: string }) {
  return {
    id: user.id,
    email: user.email,
    createdAt: user.createdAt,
    updatedAt: user.updatedAt,
  };
}

export function authRouter(db: Db, { secureCookies }: { secureCookies: boolean }): Router {
  const router = Router();

  const cookieOptions: CookieOptions = {
    httpOnly: true,
    sameSite: "lax",
    path: "/",
    secure: secureCookies,
  };
  const setSessionCookie = (res: Response, token: string) => {
    res.cookie(SESSION_COOKIE, token, { ...cookieOptions, maxAge: SESSION_MAX_AGE_MS });
  };
  const findUserByEmail = (email: string) =>
    db.select().from(users).where(eq(users.email, email)).get();

  router.post("/auth/register", async (req, res) => {
    const { email, password } = registerBodySchema.parse(req.body ?? {});
    if (findUserByEmail(email)) {
      throw emailTaken();
    }
    const passwordHash = await bcrypt.hash(password, SALT_ROUNDS);

    const { user, token } = db.transaction((tx) => {
      // Checked again: another request can take the email while this one was hashing.
      if (tx.select({ id: users.id }).from(users).where(eq(users.email, email)).get()) {
        throw emailTaken();
      }
      const now = new Date();
      const timestamp = now.toISOString();
      const ownerId = randomUUID();
      const newUser = {
        id: randomUUID(),
        email,
        passwordHash,
        ownerId,
        createdAt: timestamp,
        updatedAt: timestamp,
      };
      tx.insert(owners).values({ id: ownerId, createdAt: timestamp }).run();
      tx.insert(users).values(newUser).run();
      return { user: newUser, token: createSession(tx, newUser.id, now) };
    });

    setSessionCookie(res, token);
    res.status(201).json(publicUser(user));
  });

  router.post("/auth/login", async (req, res) => {
    const { email, password } = loginBodySchema.parse(req.body ?? {});
    const user = findUserByEmail(email);
    const matches = await bcrypt.compare(password, user?.passwordHash ?? DUMMY_PASSWORD_HASH);
    // bcrypt ignores the bytes after 72, so a longer password would match on its first 72.
    if (!user || !matches || !fitsBcrypt(password)) {
      throw createHttpError(401, "Невірний email або пароль");
    }
    setSessionCookie(res, createSession(db, user.id, new Date()));
    res.json(publicUser(user));
  });

  router.post("/auth/logout", (req, res) => {
    const token = readSessionToken(req);
    if (token !== undefined) {
      deleteSession(db, token);
    }
    res.clearCookie(SESSION_COOKIE, cookieOptions);
    res.status(204).end();
  });

  return router;
}
