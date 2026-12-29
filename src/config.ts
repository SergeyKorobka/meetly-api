import { isAbsolute } from "node:path";
import { z } from "zod";

const schema = z
  .object({
    PORT: z.coerce.number().int().min(1).max(65535).default(3001),
    NODE_ENV: z.enum(["development", "production", "test"]).default("development"),
    // Not `localhost`: it can resolve to ::1 only, and then 127.0.0.1 gets no connection.
    HOST: z.string().min(1).default("127.0.0.1"),
    DATABASE_PATH: z.string().min(1).optional(),
    IMAGES_BASE_URL: z.url({ protocol: /^https?$/ }).optional(),
  })
  .superRefine((env, ctx) => {
    if (env.NODE_ENV !== "production") return;
    // A relative path could be inside the release folder, and a deploy would replace the database.
    if (env.DATABASE_PATH === undefined || !isAbsolute(env.DATABASE_PATH)) {
      ctx.addIssue({
        code: "custom",
        path: ["DATABASE_PATH"],
        message: "DATABASE_PATH must be an absolute path when NODE_ENV=production",
      });
    }
    // The default points at localhost, which students' apps cannot reach.
    if (env.IMAGES_BASE_URL === undefined) {
      ctx.addIssue({
        code: "custom",
        path: ["IMAGES_BASE_URL"],
        message: "IMAGES_BASE_URL is required when NODE_ENV=production",
      });
    }
  })
  .transform((env) => ({
    ...env,
    DATABASE_PATH: env.DATABASE_PATH ?? "./data/app.db",
    IMAGES_BASE_URL: (env.IMAGES_BASE_URL ?? `http://localhost:${env.PORT}/images`).replace(
      /\/+$/,
      "",
    ),
  }));

export type Config = z.infer<typeof schema>;

export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const result = schema.safeParse(env);
  if (!result.success) {
    throw new Error(`Invalid environment:\n${z.prettifyError(result.error)}`);
  }
  return result.data;
}
