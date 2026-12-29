import { createMcpHandler } from "mcp-handler";
import { z } from "zod";
import { loadRecordExtractions } from "@/lib/admin/extractions";
import { loadAdminRecords } from "@/lib/admin/records";
import {
  getMcpRecord,
  listMcpRecords,
  readMcpRecordImage,
} from "@/lib/mcp/admin-records";

export const maxDuration = 30;

const databaseId = z.string().uuid();
const readOnlyAnnotations = {
  readOnlyHint: true,
  destructiveHint: false,
  idempotentHint: true,
  openWorldHint: false,
};

function toolError(error: unknown) {
  console.error("Admin MCP tool failed", error);
  return {
    isError: true as const,
    content: [
      {
        type: "text" as const,
        text: error instanceof Error ? error.message : "The MCP request failed",
      },
    ],
  };
}

const mcpHandler = createMcpHandler(
  (server) => {
    server.registerTool(
      "list_recorded_forms",
      {
        title: "List recorded forms",
        description:
          "List saved QA form records and their image attachment IDs without scraping the admin website.",
        inputSchema: z.object({
          regionCode: z.string().min(1).optional(),
          templateKey: z.string().min(1).optional(),
          limit: z.number().int().min(1).max(100).default(50),
        }),
        annotations: readOnlyAnnotations,
      },
      async (filters) => {
        try {
          const result = listMcpRecords(await loadAdminRecords(), filters);
          return {
            content: [{ type: "text", text: JSON.stringify(result, null, 2) }],
            structuredContent: result,
          };
        } catch (error) {
          return toolError(error);
        }
      },
    );

    server.registerTool(
      "get_recorded_form",
      {
        title: "Get recorded form",
        description:
          "Read one saved QA form, including its answers, machine-extracted document fields and text (when its pages have been read), exact form version, history, and image attachment IDs.",
        inputSchema: z.object({ recordId: databaseId }),
        annotations: readOnlyAnnotations,
      },
      async ({ recordId }) => {
        try {
          const [data, extractions] = await Promise.all([
            loadAdminRecords(),
            loadRecordExtractions(recordId),
          ]);
          const result = getMcpRecord(data, recordId, extractions);
          return {
            content: [{ type: "text", text: JSON.stringify(result, null, 2) }],
            structuredContent: result,
          };
        } catch (error) {
          return toolError(error);
        }
      },
    );

    server.registerTool(
      "read_record_image",
      {
        title: "Read record image",
        description:
          "Return an attached recorded-form image directly as MCP image content. Images too large for a Vercel response use a fresh short-lived private link.",
        inputSchema: z.object({
          recordId: databaseId,
          attachmentId: databaseId,
        }),
        annotations: readOnlyAnnotations,
      },
      async ({ recordId, attachmentId }) => {
        try {
          const result = await readMcpRecordImage(
            await loadAdminRecords(),
            recordId,
            attachmentId,
          );
          return { content: result.content };
        } catch (error) {
          return toolError(error);
        }
      },
    );
  },
  {
    serverInfo: { name: "qa-forms-admin", version: "1.0.0" },
    instructions:
      "Use list_recorded_forms, then get_recorded_form, then read_record_image with the returned record and attachment IDs. Prefer machineExtracted from get_recorded_form over opening images; it is machine-read, so check the image when needsReview is true or a value matters. All tools are read-only.",
    maxSubscriptions: 0,
  },
);

function originIsAllowed(request: Request) {
  const origin = request.headers.get("origin");
  if (!origin) return true;

  const requestUrl = new URL(request.url);
  const originUrl = new URL(origin);
  if (originUrl.origin === requestUrl.origin) return true;
  return (
    originUrl.hostname === "localhost" || originUrl.hostname === "127.0.0.1"
  );
}

async function handler(request: Request) {
  if (!originIsAllowed(request)) {
    return Response.json(
      { error: "Origin is not allowed" },
      {
        status: 403,
        headers: {
          "cache-control": "no-store",
          "x-content-type-options": "nosniff",
        },
      },
    );
  }

  const response = await mcpHandler(request);
  const headers = new Headers(response.headers);
  headers.set("cache-control", "no-store");
  headers.set("x-content-type-options", "nosniff");
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
}

export { handler as GET, handler as POST };
