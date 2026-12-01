import { z } from "zod";

const databaseIdSchema = z.string().regex(
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i,
);

export const usernameSchema = z
  .string()
  .trim()
  .toLowerCase()
  .regex(/^[a-z0-9][a-z0-9._-]{2,31}$/);

export const operatorLoginSchema = z
  .object({
    username: usernameSchema,
    pin: z.string().regex(/^\d{6,12}$/),
  })
  .strict();

export const createUserSchema = z
  .object({
    facilityId: databaseIdSchema,
    displayName: z.string().trim().min(1).max(120),
    role: z.enum(["operator", "qa", "admin", "auditor"]),
    username: usernameSchema.optional(),
    email: z.email().trim().toLowerCase().optional(),
    credential: z.string().min(6).max(128),
    regionIds: z.array(databaseIdSchema).max(100).default([]),
  })
  .strict()
  .superRefine((value, context) => {
    if (new Set(value.regionIds).size !== value.regionIds.length) {
      context.addIssue({ code: "custom", path: ["regionIds"], message: "Region ids must be unique" });
    }

    if (value.role === "operator") {
      if (!value.username) {
        context.addIssue({ code: "custom", path: ["username"], message: "Username is required" });
      }
      if (value.email) {
        context.addIssue({ code: "custom", path: ["email"], message: "Operators do not use email login" });
      }
      if (!/^\d{6,12}$/.test(value.credential)) {
        context.addIssue({ code: "custom", path: ["credential"], message: "PIN must contain 6 to 12 digits" });
      }
      return;
    }

    if (!value.email) {
      context.addIssue({ code: "custom", path: ["email"], message: "Email is required" });
    }
    if (value.username) {
      context.addIssue({ code: "custom", path: ["username"], message: "Email users do not use an operator username" });
    }
    if (value.credential.length < 12) {
      context.addIssue({ code: "custom", path: ["credential"], message: "Password must contain at least 12 characters" });
    }
  });

export function operatorEmail(username: string) {
  return `${username}@operators.qa-forms.invalid`;
}
