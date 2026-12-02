import { z } from "zod";

const fieldId = z.string().regex(/^[a-z][a-zA-Z0-9]*$/);

const photoFieldSchema = z
  .object({
    id: fieldId,
    label: z.string(),
    type: z.literal("photos"),
    big: z.boolean().optional(),
    required: z.boolean().optional(),
    minFiles: z.number().int().positive().optional(),
    maxFiles: z.number().int().positive().optional(),
    maxBytes: z.number().int().positive().optional(),
    allowedMimeTypes: z.array(z.string().min(1)).min(1).optional(),
  })
  .strict();

const textFieldSchema = z
  .object({
    id: fieldId,
    label: z.string().min(1),
    type: z.literal("text"),
    required: z.boolean().optional(),
    placeholder: z.string().optional(),
    wide: z.boolean().optional(),
  })
  .strict();

export const formDefinitionSchema = z
  .object({
    name: z.string().min(1),
    code: z.string().min(1),
    scope: z.enum(["line", "facility"]),
    category: z.string().min(1),
    frequency: z.string().min(1),
    description: z.string().min(1).optional(),
    sections: z
      .array(
        z
          .object({
            title: z.string(),
            fields: z.array(
              z.discriminatedUnion("type", [photoFieldSchema, textFieldSchema]),
            ),
          })
          .strict(),
      )
      .min(1),
    noPaper: z.boolean().optional(),
    order: z.number().finite(),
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
