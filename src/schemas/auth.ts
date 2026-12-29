import { z } from "zod";
import "zod-openapi";
import { jsonObjectError } from "./common.js";
import { emailSchema } from "./tokens.js";

const PASSWORD_MESSAGE = "Пароль — від 8 до 64 символів";

/** bcrypt ignores everything after this many bytes. */
const BCRYPT_MAX_BYTES = 72;

export function fitsBcrypt(password: string): boolean {
  return Buffer.byteLength(password, "utf8") <= BCRYPT_MAX_BYTES;
}

export const registerBodySchema = z.strictObject(
  {
    email: emailSchema,
    password: z
      .string({ error: PASSWORD_MESSAGE })
      .min(8, { error: PASSWORD_MESSAGE })
      .max(64, { error: PASSWORD_MESSAGE })
      .refine(fitsBcrypt, { error: PASSWORD_MESSAGE })
      .meta({ description: "8–64 символи, не більше 72 байтів у UTF-8" }),
  },
  { error: jsonObjectError },
);

/** The "" of `.catch("")` is internal. In the docs both login fields are plain and required. */
const hideCatchDefault = ({ jsonSchema }: { jsonSchema: Record<string, unknown> }) => {
  delete jsonSchema.default;
};

/**
 * Login checks no formats. A missing, empty, or non-string field becomes "", which matches no
 * account, so it takes the same path as a wrong password: the compare and the same 401.
 */
export const loginBodySchema = z.strictObject(
  {
    email: z.string().trim().toLowerCase().catch("").meta({ override: hideCatchDefault }),
    password: z.string().catch("").meta({ override: hideCatchDefault }),
  },
  { error: jsonObjectError },
);
