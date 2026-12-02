const uuidPattern = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const regionCodePattern = /^[A-Z0-9-]{2,32}$/;
const templateKeyPattern = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

export type RegulatedDraftRequest = {
  facilityId: string;
  workflowId: string | null;
  regionCode: string | null;
  templateKey: string | null;
  expectedDraftRevision: number;
  idempotencyKey: string;
  eventAt: string;
  answers: Record<string, unknown>;
};

export type RegulatedDraftReadRequest = {
  action: "list-drafts" | "get-draft";
  facilityId: string;
  workflowId: string | null;
};

export function parseRegulatedDraftRequest(value: unknown): RegulatedDraftRequest | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const body = value as Record<string, unknown>;
  if (body.action !== "save-draft") return null;

  const facilityId = String(body.facilityId ?? "");
  const workflowId = body.workflowId == null ? null : String(body.workflowId);
  const regionCode = body.regionCode == null ? null : String(body.regionCode);
  const templateKey = body.templateKey == null ? null : String(body.templateKey);
  const expectedDraftRevision = Number(body.expectedDraftRevision);
  const idempotencyKey = String(body.idempotencyKey ?? "");
  const eventAt = String(body.eventAt ?? "");
  const answers = body.answers;

  if (!uuidPattern.test(facilityId) || !uuidPattern.test(idempotencyKey)) return null;
  if (workflowId !== null && !uuidPattern.test(workflowId)) return null;
  if (!Number.isInteger(expectedDraftRevision) || expectedDraftRevision < 0) return null;
  if (!eventAt || Number.isNaN(Date.parse(eventAt))) return null;
  if (!answers || typeof answers !== "object" || Array.isArray(answers)) return null;

  if (workflowId === null) {
    if (expectedDraftRevision !== 0) return null;
    if (!regionCode || !regionCodePattern.test(regionCode)) return null;
    if (!templateKey || !templateKeyPattern.test(templateKey)) return null;
  }

  return {
    facilityId,
    workflowId,
    regionCode,
    templateKey,
    expectedDraftRevision,
    idempotencyKey,
    eventAt,
    answers: answers as Record<string, unknown>,
  };
}

export function parseRegulatedDraftReadRequest(value: unknown): RegulatedDraftReadRequest | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const body = value as Record<string, unknown>;
  if (body.action !== "list-drafts" && body.action !== "get-draft") return null;

  const facilityId = String(body.facilityId ?? "");
  const workflowId = body.workflowId == null ? null : String(body.workflowId);
  if (!uuidPattern.test(facilityId)) return null;
  if (body.action === "get-draft" && (!workflowId || !uuidPattern.test(workflowId))) return null;
  if (body.action === "list-drafts" && workflowId !== null) return null;

  return { action: body.action, facilityId, workflowId };
}
