import type { RequestHandler } from "express";
import { rateLimit } from "express-rate-limit";
import createHttpError from "http-errors";

export const RATE_LIMIT_MESSAGE = "Забагато спроб. Спробуйте пізніше";

const HOUR_MS = 60 * 60 * 1000;
const FIFTEEN_MINUTES_MS = 15 * 60 * 1000;

function perIp(windowMs: number): RequestHandler {
  return rateLimit({
    windowMs,
    limit: 50,
    standardHeaders: "draft-8",
    legacyHeaders: false,
    handler: (_req, _res, next) => {
      next(createHttpError(429, RATE_LIMIT_MESSAGE));
    },
  });
}

/** Each route has its own counter. High on purpose: students in one network share an IP. */
export function createRateLimits() {
  return {
    tokens: perIp(HOUR_MS),
    register: perIp(HOUR_MS),
    login: perIp(FIFTEEN_MINUTES_MS),
  };
}
