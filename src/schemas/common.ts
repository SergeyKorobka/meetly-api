import type { z } from "zod";

/** The `error` option for a body object: a custom text for "not an object", defaults otherwise. */
export const jsonObjectError = (issue: z.core.$ZodRawIssue) =>
  issue.code === "invalid_type" ? "Тіло запиту має бути JSON-обʼєктом" : undefined;
