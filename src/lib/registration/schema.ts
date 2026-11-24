import { z } from "zod";
export const registrationEmail = z
  .string()
  .trim()
  .toLowerCase()
  .pipe(z.email().max(254));
export const sendCodeSchema = z.object({ email: registrationEmail }).strict();
export const verifyCodeSchema = sendCodeSchema
  .extend({ challenge: z.string().uuid(), code: z.string().regex(/^\d{6}$/) })
  .strict();
export const mailConfigSchema = z
  .object({
    version: z.literal(1),
    host: z
      .string()
      .trim()
      .min(1)
      .max(253)
      .regex(/^[a-zA-Z0-9.-]+$/),
    port: z.union([z.literal(465), z.literal(587)]),
    user: registrationEmail,
    password: z
      .string()
      .min(1)
      .max(512)
      .refine((v) => !/[\r\n]/.test(v)),
    from: registrationEmail,
  })
  .strict();
export type MailConfig = z.infer<typeof mailConfigSchema>;
