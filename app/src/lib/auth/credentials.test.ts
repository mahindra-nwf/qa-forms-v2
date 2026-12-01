import { describe, expect, it } from "vitest";
import {
  createUserSchema,
  operatorEmail,
  operatorLoginSchema,
} from "./credentials.ts";

const facilityId = "10000000-0000-0000-0000-000000000010";

describe("operator credentials", () => {
  it("normalizes usernames and accepts a six-digit PIN", () => {
    const result = operatorLoginSchema.parse({ username: " Operator.One ", pin: "123456" });
    expect(result.username).toBe("operator.one");
    expect(operatorEmail(result.username)).toBe("operator.one@operators.qa-forms.invalid");
  });

  it("rejects short and nonnumeric PINs", () => {
    expect(operatorLoginSchema.safeParse({ username: "operator", pin: "12345" }).success).toBe(false);
    expect(operatorLoginSchema.safeParse({ username: "operator", pin: "12345x" }).success).toBe(false);
  });
});

describe("admin-created users", () => {
  it("requires operators to use username and PIN", () => {
    expect(
      createUserSchema.safeParse({
        facilityId,
        displayName: "Operator One",
        role: "operator",
        username: "operator.one",
        credential: "123456",
        regionIds: [],
      }).success,
    ).toBe(true);

    expect(
      createUserSchema.safeParse({
        facilityId,
        displayName: "Operator One",
        role: "operator",
        email: "operator@example.com",
        credential: "123456",
        regionIds: [],
      }).success,
    ).toBe(false);
  });

  it("requires QA and admins to use email and a longer password", () => {
    expect(
      createUserSchema.safeParse({
        facilityId,
        displayName: "QA One",
        role: "qa",
        email: "qa@example.com",
        credential: "long-password",
        regionIds: [],
      }).success,
    ).toBe(true);

    expect(
      createUserSchema.safeParse({
        facilityId,
        displayName: "QA One",
        role: "qa",
        email: "qa@example.com",
        credential: "short",
        regionIds: [],
      }).success,
    ).toBe(false);
  });
});
