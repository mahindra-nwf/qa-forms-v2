import { createRequire } from "node:module";
import { describe, expect, it } from "vitest";

const require = createRequire(import.meta.url);
const { formTemplateKey } = require("../../../../form-identity.js") as {
  formTemplateKey: (regionCode: string, fileName: string) => string;
};
const { listRegions } = require("../../../../server.js") as {
  listRegions: () => Array<{
    id: string;
    logs: Array<{ file: string; templateKey: string }>;
  }>;
};

describe("frontend form catalog identity", () => {
  it("matches every regional log to one unique stable template key", () => {
    const logs = listRegions().flatMap(region => region.logs.map(log => ({ region, log })));
    expect(logs).toHaveLength(53);
    expect(new Set(logs.map(({ log }) => log.templateKey))).toHaveLength(53);
    for (const { region, log } of logs) {
      expect(log.templateKey).toBe(formTemplateKey(region.id, log.file));
    }
  });

  it("preserves the Receiving Documents pilot key", () => {
    expect(formTemplateKey("RECEIVING-SHIPPING", "receiving-documents.json"))
      .toBe("receiving-documents");
  });
});
