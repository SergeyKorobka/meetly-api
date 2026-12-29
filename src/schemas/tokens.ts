import { z } from "zod";
import "zod-openapi";
import { jsonObjectError } from "./common.js";

const EMAIL_MESSAGE = "Вкажіть коректний email";

export const emailSchema = z
  .string({ error: EMAIL_MESSAGE })
  .trim()
  .toLowerCase()
  .max(254, { error: EMAIL_MESSAGE })
  .pipe(z.email({ error: EMAIL_MESSAGE }))
  .meta({
    description: "Без пробілів по краях, у нижньому регістрі; до 254 символів",
    override: ({ jsonSchema }) => {
      jsonSchema.format = "email";
    },
  });

export const OWN_EMAIL_MESSAGE = "Вкажіть власний email";

// Reserved by RFC 2606. Everyone who sends the Swagger example unedited would share one owner.
const RESERVED_DOMAINS = ["example.com", "example.org", "example.net"];

function hasReservedDomain(email: string): boolean {
  const domain = email.slice(email.lastIndexOf("@") + 1);
  return RESERVED_DOMAINS.some((r) => domain === r || domain.endsWith(`.${r}`));
}

// In a pipe, so a broken address gets only the format error.
const ownEmailSchema = emailSchema.pipe(
  z.string().refine((email) => !hasReservedDomain(email), { error: OWN_EMAIL_MESSAGE }),
);

export const createTokenBodySchema = z.strictObject(
  { email: ownEmailSchema },
  { error: jsonObjectError },
);
