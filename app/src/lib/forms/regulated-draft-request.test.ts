import { describe, expect, it } from "vitest";

import {
  parseRegulatedDraftReadRequest,
  parseRegulatedDraftRequest,
} from "../../../../supabase/functions/_shared/regulated-draft-request.ts";

const validCreate = {
  action: "save-draft",
  facilityId: "10000000-0000-0000-0000-000000000010",
  regionCode: "RM1",
  templateKey: "rm1-label-sign-out-091",
  expectedDraftRevision: 0,
  idempotencyKey: "41000000-0000-0000-0000-000000000001",
  eventAt: "2026-12-01T20:00:00.000Z",
  answers: { date: "2026-12-01" },
};

describe("regulated draft request", () => {
  it("accepts a new draft with stable facility, region, and template identity", () => {
    expect(parseRegulatedDraftRequest(validCreate)).toMatchObject({
      workflowId: null,
      regionCode: "RM1",
      templateKey: "rm1-label-sign-out-091",
      expectedDraftRevision: 0,
    });
  });

  it("accepts an update without allowing the browser to replace form identity", () => {
    expect(parseRegulatedDraftRequest({
      ...validCreate,
      workflowId: "51000000-0000-0000-0000-000000000001",
      regionCode: undefined,
      templateKey: undefined,
      expectedDraftRevision: 3,
    })).toMatchObject({
      workflowId: "51000000-0000-0000-0000-000000000001",
      regionCode: null,
      templateKey: null,
      expectedDraftRevision: 3,
    });
  });

  it("rejects a create with a nonzero expected revision", () => {
    expect(parseRegulatedDraftRequest({ ...validCreate, expectedDraftRevision: 1 })).toBeNull();
  });

  it("rejects arrays and malformed identifiers at the trust boundary", () => {
    expect(parseRegulatedDraftRequest({ ...validCreate, answers: [] })).toBeNull();
    expect(parseRegulatedDraftRequest({ ...validCreate, templateKey: "RM1 unsafe" })).toBeNull();
    expect(parseRegulatedDraftRequest({ ...validCreate, facilityId: "not-a-uuid" })).toBeNull();
  });

  it("accepts list and exact-draft reads with the minimum identifiers", () => {
    expect(parseRegulatedDraftReadRequest({
      action: "list-drafts",
      facilityId: validCreate.facilityId,
    })).toEqual({
      action: "list-drafts",
      facilityId: validCreate.facilityId,
      workflowId: null,
    });
    expect(parseRegulatedDraftReadRequest({
      action: "get-draft",
      facilityId: validCreate.facilityId,
      workflowId: "51000000-0000-0000-0000-000000000001",
    })).toMatchObject({ action: "get-draft" });
  });

  it("rejects ambiguous or incomplete draft reads", () => {
    expect(parseRegulatedDraftReadRequest({
      action: "list-drafts",
      facilityId: validCreate.facilityId,
      workflowId: "51000000-0000-0000-0000-000000000001",
    })).toBeNull();
    expect(parseRegulatedDraftReadRequest({
      action: "get-draft",
      facilityId: validCreate.facilityId,
    })).toBeNull();
  });
});
