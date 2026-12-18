"use client";

import { useState } from "react";

type RecordActionsProps = {
  recordId: string;
  attachmentId?: string;
  fileName?: string;
  returnTo: string;
};

export function DeleteRecordButton({ recordId, returnTo }: RecordActionsProps) {
  return (
    <DeleteButton
      body={{ recordId }}
      label="Delete record"
      confirmation="Delete this entire record and all of its images? This cannot be undone."
      returnTo={returnTo}
    />
  );
}

export function DeleteAttachmentButton({ recordId, attachmentId, fileName, returnTo }: RecordActionsProps) {
  return (
    <DeleteButton
      body={{ recordId, attachmentId }}
      label="Delete image"
      confirmation={`Delete ${fileName ?? "this image"}? This cannot be undone.`}
      returnTo={returnTo}
    />
  );
}

/** Shared delete call for the buttons above and the photo grid. Returns true when the item was deleted. */
export async function runDelete(body: { recordId: string; attachmentId?: string }, confirmation: string, returnTo: string) {
  if (!window.confirm(confirmation)) return false;
  try {
    const response = await fetch("/api/admin/records", {
      method: "DELETE",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    });
    const result = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(typeof result.error === "string" ? result.error : "Delete failed");
    if (typeof result.warning === "string") window.alert(result.warning);
    window.location.assign(returnTo);
    return true;
  } catch (error) {
    window.alert(error instanceof Error ? error.message : "Delete failed");
    return false;
  }
}

function DeleteButton({
  body,
  label,
  confirmation,
  returnTo,
}: {
  body: { recordId: string; attachmentId?: string };
  label: string;
  confirmation: string;
  returnTo: string;
}) {
  const [busy, setBusy] = useState(false);

  async function handleDelete() {
    if (busy || !window.confirm(confirmation)) return;
    setBusy(true);

    try {
      const response = await fetch("/api/admin/records", {
        method: "DELETE",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(body),
      });
      const result = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(typeof result.error === "string" ? result.error : "Delete failed");
      if (typeof result.warning === "string") window.alert(result.warning);
      window.location.assign(returnTo);
    } catch (error) {
      setBusy(false);
      window.alert(error instanceof Error ? error.message : "Delete failed");
    }
  }

  return (
    <button className="danger-button" type="button" onClick={handleDelete} disabled={busy}>
      {busy ? "Deleting…" : label}
    </button>
  );
}
