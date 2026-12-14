import { z } from "zod";

const fieldId = z.string().regex(/^[a-z][a-zA-Z0-9]*$/);
const label = z.string();
const nonEmptyText = z.string().min(1);
const stringOptions = z.array(nonEmptyText).min(1);

const tableColumnSchema = z
  .object({
    id: fieldId,
    label,
    type: z.enum([
      "checkbox",
      "date",
      "number",
      "passfail",
      "photo",
      "photos",
      "select",
      "text",
      "time",
    ]),
    checkLabel: z.string().optional(),
    each: z.string().optional(),
    group: z.string().optional(),
    mergeLabel: z.boolean().optional(),
    naUnless: z.string().optional(),
    options: stringOptions.optional(),
    required: z.boolean().optional(),
    short: z.string().optional(),
    span: z.number().int().positive().optional(),
    unit: z.string().optional(),
  })
  .strict();

const columnListSchema = z.array(fieldId).min(1);

const tableLayoutSchema = z
  .object({
    title: z.string(),
    columns: columnListSchema.optional(),
    clusters: z
      .array(
        z
          .object({
            title: nonEmptyText,
            columns: columnListSchema,
          })
          .strict(),
      )
      .min(1)
      .optional(),
  })
  .strict()
  .superRefine((layout, context) => {
    if (!layout.columns && !layout.clusters) {
      context.addIssue({
        code: "custom",
        message: "A table layout needs columns or clusters",
      });
    }
  });

const tableRowTypeSchema = z
  .object({
    id: fieldId,
    label: nonEmptyText,
    tag: nonEmptyText,
    columns: columnListSchema.optional(),
    layout: z.array(tableLayoutSchema).min(1).optional(),
    oneLine: z.boolean().optional(),
  })
  .strict();

const tableFieldSchema = z
  .object({
    id: fieldId,
    label,
    type: z.literal("table"),
    columns: z.array(tableColumnSchema).min(1),
    display: z.enum(["cards", "table"]).optional(),
    fixedRows: z
      .array(
        z.union([
          nonEmptyText,
          z
            .object({
              label: nonEmptyText,
              sub: nonEmptyText,
            })
            .strict(),
        ]),
      )
      .min(1)
      .optional(),
    hint: z.string().optional(),
    rowHeader: z.string().optional(),
    rowTypes: z.array(tableRowTypeSchema).min(1).optional(),
    rows: z.number().int().positive().optional(),
    rowsFrom: z.string().optional(),
  })
  .strict()
  .superRefine((table, context) => {
    const columnIds = new Set(table.columns.map((column) => column.id));
    const references = (table.rowTypes ?? []).flatMap((rowType) => [
      ...(rowType.columns ?? []),
      ...(rowType.layout ?? []).flatMap((layout) => [
        ...(layout.columns ?? []),
        ...(layout.clusters ?? []).flatMap((cluster) => cluster.columns),
      ]),
    ]);

    for (const reference of references) {
      if (!columnIds.has(reference)) {
        context.addIssue({
          code: "custom",
          message: `Table layout references unknown column: ${reference}`,
        });
      }
    }
  });

const photoFieldSchema = z
  .object({
    id: fieldId,
    label,
    type: z.literal("photos"),
    big: z.boolean().optional(),
    required: z.boolean().optional(),
    minFiles: z.number().int().positive().optional(),
    maxFiles: z.number().int().positive().optional(),
    maxBytes: z.number().int().positive().optional(),
    allowedMimeTypes: stringOptions.optional(),
  })
  .strict();

const textFieldSchema = z
  .object({
    id: fieldId,
    label,
    type: z.literal("text"),
    hint: z.string().optional(),
    placeholder: z.string().optional(),
    prefill: z.string().optional(),
    required: z.boolean().optional(),
    wide: z.boolean().optional(),
  })
  .strict();

const textareaFieldSchema = z
  .object({
    id: fieldId,
    label,
    type: z.literal("textarea"),
    hint: z.string().optional(),
  })
  .strict();

const dateFieldSchema = z
  .object({
    id: fieldId,
    label,
    type: z.literal("date"),
    default: z.string().optional(),
    required: z.boolean().optional(),
  })
  .strict();

const timeFieldSchema = z
  .object({
    id: fieldId,
    label,
    type: z.literal("time"),
    required: z.boolean().optional(),
  })
  .strict();

const numberFieldSchema = z
  .object({
    id: fieldId,
    label,
    type: z.literal("number"),
    hint: z.string().optional(),
    required: z.boolean().optional(),
    unit: z.string().optional(),
  })
  .strict();

const checkboxFieldSchema = z
  .object({
    id: fieldId,
    label,
    type: z.literal("checkbox"),
    checkLabel: z.string().optional(),
  })
  .strict();

const selectFieldSchema = z
  .object({
    id: fieldId,
    label,
    type: z.literal("select"),
    options: stringOptions,
    prefill: z.string().optional(),
    required: z.boolean().optional(),
    span: z.number().int().positive().optional(),
  })
  .strict();

const passFailFieldSchema = z
  .object({
    id: fieldId,
    label,
    type: z.literal("passfail"),
    options: stringOptions,
    required: z.boolean().optional(),
  })
  .strict();

const noteLineSchema = z.union([
  nonEmptyText,
  z
    .object({
      b: z.string(),
      t: z.string(),
    })
    .strict(),
]);

const noteFieldSchema = z
  .object({
    id: fieldId,
    type: z.literal("note"),
    lines: z.array(noteLineSchema).min(1),
  })
  .strict();

const infoFieldSchema = z
  .object({
    id: fieldId,
    label: label.optional(),
    type: z.literal("info"),
    body: z.array(z.array(z.string()).min(1)).min(1).optional(),
    head: z.array(z.string()).min(1).optional(),
    rowsFor: z.string().optional(),
    strong: z.boolean().optional(),
    title: z.string().optional(),
  })
  .strict();

const matrixFieldSchema = z
  .object({
    id: fieldId,
    label,
    type: z.literal("matrix"),
    hint: z.string().optional(),
    initials: z.string().optional(),
    columns: z
      .array(z.object({ id: fieldId, label: nonEmptyText }).strict())
      .min(1),
    items: z
      .array(
        z
          .object({
            id: fieldId,
            label: nonEmptyText,
            reading: z
              .object({ label: nonEmptyText, unit: nonEmptyText })
              .strict()
              .optional(),
          })
          .strict(),
      )
      .min(1),
  })
  .strict();

const fieldSchema = z.discriminatedUnion("type", [
  checkboxFieldSchema,
  dateFieldSchema,
  infoFieldSchema,
  matrixFieldSchema,
  noteFieldSchema,
  numberFieldSchema,
  passFailFieldSchema,
  photoFieldSchema,
  selectFieldSchema,
  tableFieldSchema,
  textFieldSchema,
  textareaFieldSchema,
  timeFieldSchema,
]);

export const formDefinitionSchema = z
  .object({
    name: nonEmptyText,
    code: nonEmptyText,
    scope: z.enum(["line", "product"]),
    category: nonEmptyText.optional(),
    frequency: z.string(),
    description: nonEmptyText.optional(),
    sections: z
      .array(
        z
          .object({
            title: z.string(),
            fields: z.array(fieldSchema).min(1),
            side: z.boolean().optional(),
          })
          .strict(),
      )
      .min(1),
    group: nonEmptyText.optional(),
    groupOrder: z.number().finite().optional(),
    nameIf: z
      .object({
        field: fieldId,
        value: nonEmptyText,
        name: nonEmptyText,
      })
      .strict()
      .optional(),
    noPaper: z.boolean().optional(),
    hideMeta: z.boolean().optional(),
    order: z.number().finite().optional(),
  })
  .strict();

export const receivingDocumentsDefinitionSchema = formDefinitionSchema.superRefine(
  (definition, context) => {
    const fields = definition.sections.flatMap((section) => section.fields);
    const documents = fields.find((field) => field.id === "documents");
    const uploader = fields.find((field) => field.id === "uploader");

    if (documents?.type !== "photos" || documents.required !== true) {
      context.addIssue({
        code: "custom",
        message: "Receiving Documents requires at least one document photo",
      });
    }

    if (
      documents?.type !== "photos" ||
      documents.minFiles !== 1 ||
      documents.maxFiles !== 10 ||
      documents.maxBytes !== 6 * 1024 * 1024 ||
      documents.allowedMimeTypes?.join(",") !==
        "image/jpeg,image/png,image/heic,image/heif"
    ) {
      context.addIssue({
        code: "custom",
        message: "Receiving Documents requires the published photo limits",
      });
    }

    if (uploader?.type !== "text" || uploader.required !== true) {
      context.addIssue({
        code: "custom",
        message: "Receiving Documents requires the uploader name",
      });
    }
  },
);

export type FormDefinition = z.infer<typeof formDefinitionSchema>;
