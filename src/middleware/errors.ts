import type { ErrorRequestHandler, RequestHandler } from "express";
import createHttpError, { isHttpError } from "http-errors";
import { z } from "zod";

export type ValidationErrors = Record<string, string[]>;

/** Build a 400 error from a Zod error: `errors` keyed by request field name. */
export function validationError(error: z.ZodError): createHttpError.HttpError {
  // No prototype: a request can name a field `constructor` or `__proto__`.
  const errors: ValidationErrors = Object.create(null);
  let first: string | undefined;
  const add = (key: string, message: string) => {
    const messages = (errors[key] ??= []);
    // One value can fail several checks with the same text (amount 0.5: not whole, below 1).
    if (!messages.includes(message)) {
      messages.push(message);
    }
    first ??= message;
  };
  for (const issue of error.issues) {
    if (issue.code === "unrecognized_keys") {
      for (const key of issue.keys) {
        add([...issue.path, key].join("."), `Невідоме поле: ${key}`);
      }
    } else {
      add(issue.path.length > 0 ? issue.path.join(".") : "_", issue.message);
    }
  }
  return Object.assign(createHttpError(400, first ?? "Некоректний запит"), { errors });
}

/** A 400 for one field, for the checks that need the database. */
export function fieldError(field: string, message: string): createHttpError.HttpError {
  return Object.assign(createHttpError(400, message), { errors: { [field]: [message] } });
}

export const notFoundHandler: RequestHandler = (_req, _res, next) => {
  next(createHttpError(404, "Не знайдено"));
};

export const errorHandler: ErrorRequestHandler = (err: unknown, _req, res, next) => {
  if (res.headersSent) {
    next(err);
    return;
  }
  if (err instanceof z.ZodError) {
    err = validationError(err);
  }
  // A path parameter that cannot be decoded (`/meetups/%ZZ`) cannot name anything that exists.
  if (err instanceof URIError) {
    err = createHttpError(404, "Не знайдено");
  }
  if (isHttpError(err) && err.status < 500) {
    // body-parser errors (bad JSON, too large) carry a `type`; do not leak parser details.
    if ("type" in err && err.status === 400) {
      res.status(400).json({ message: "Некоректний JSON у тілі запиту" });
      return;
    }
    const errors = (err as { errors?: ValidationErrors }).errors;
    res
      .status(err.status)
      .json(errors ? { message: err.message, errors } : { message: err.message });
    return;
  }
  console.error(err);
  res.status(500).json({ message: "Внутрішня помилка сервера" });
};
