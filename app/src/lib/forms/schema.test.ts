import { readFileSync, readdirSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import {
  formDefinitionSchema,
  receivingDocumentsDefinitionSchema,
} from "./schema";

const receivingDocuments = JSON.parse(
  readFileSync(
    resolve(
      process.cwd(),
      "..",
      "regions",
      "RECEIVING-SHIPPING",
      "logs",
      "receiving-documents.json",
    ),
    "utf8",
  ),
);

describe("formDefinitionSchema", () => {
  it("accepts every existing log definition", () => {
    const regionsDirectory = resolve(process.cwd(), "..", "regions");
    const definitions = readdirSync(regionsDirectory, { withFileTypes: true })
      .filter((entry) => entry.isDirectory())
      .flatMap((region) => {
        const logsDirectory = resolve(regionsDirectory, region.name, "logs");

        return readdirSync(logsDirectory)
          .filter((fileName) => fileName.endsWith(".json"))
          .map((fileName) => ({
            path: `${region.name}/${fileName}`,
            definition: JSON.parse(
              readFileSync(resolve(logsDirectory, fileName), "utf8"),
            ),
          }));
      });

    expect(definitions).toHaveLength(53);

    for (const { path, definition } of definitions) {
      expect(
        formDefinitionSchema.safeParse(definition),
        `${path} must match the shared form schema`,
      ).toMatchObject({ success: true });
    }
  });

  it("accepts the existing Receiving Documents definition", () => {
    expect(receivingDocumentsDefinitionSchema.parse(receivingDocuments)).toEqual(
      receivingDocuments,
    );
  });

  it("rejects an uploader field that is not required", () => {
    const changed = structuredClone(receivingDocuments);
    delete changed.sections[1].fields[0].required;

    expect(() => receivingDocumentsDefinitionSchema.parse(changed)).toThrow(
      "Receiving Documents requires the uploader name",
    );
  });

  it("rejects an optional Receiving Documents photo field", () => {
    const changed = structuredClone(receivingDocuments);
    delete changed.sections[0].fields[0].required;

    expect(() => receivingDocumentsDefinitionSchema.parse(changed)).toThrow(
      "Receiving Documents requires at least one document photo",
    );
  });

  it("rejects Receiving Documents without versioned photo limits", () => {
    const changed = structuredClone(receivingDocuments);
    delete changed.sections[0].fields[0].maxBytes;

    expect(() => receivingDocumentsDefinitionSchema.parse(changed)).toThrow(
      "Receiving Documents requires the published photo limits",
    );
  });

  it("rejects unknown field types", () => {
    const changed = structuredClone(receivingDocuments);
    changed.sections[0].fields[0].type = "file";

    expect(() => formDefinitionSchema.parse(changed)).toThrow();
  });
});
