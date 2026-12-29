import { z } from "zod";
import "zod-openapi";
import { jsonObjectError } from "./common.js";
import { emailSchema } from "./tokens.js";

const NAME_MESSAGE = "Імʼя — від 2 до 50 символів";
export const TICKETS_MESSAGE = "Від 1 до 5 квитків";

export const registrationBodySchema = z.strictObject(
  {
    name: z
      .string({ error: NAME_MESSAGE })
      .trim()
      .min(2, { error: NAME_MESSAGE })
      .max(50, { error: NAME_MESSAGE }),
    email: emailSchema,
    tickets: z
      .number({ error: TICKETS_MESSAGE })
      .int({ error: TICKETS_MESSAGE })
      .min(1, { error: TICKETS_MESSAGE })
      .max(5, { error: TICKETS_MESSAGE }),
  },
  { error: jsonObjectError },
);
