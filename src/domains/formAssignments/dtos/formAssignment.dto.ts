import { z } from "zod";
import { Types } from "mongoose";

const objectIdField = z.string().refine((v) => Types.ObjectId.isValid(v), {
  message: "ID inválido",
});

const openEvaluatorsLimitField = z.number().int().min(1).max(100);

const GradedEvaluatorDto = z.object({
  userId: objectIdField,
  scheduledAt: z.string().datetime({ offset: true }).optional().nullable(),
  consolidationWeight: z.number().min(0).max(100).optional().nullable(),
});

export const CreateFormAssignmentDto = z.object({
  formId: objectIdField,
  gradedEvaluators: z.array(GradedEvaluatorDto).optional().default([]),
  accessMode: z.enum(["restricted", "open"]).optional().default("restricted"),
  openEvaluatorsLimit: openEvaluatorsLimitField.optional(),
  restrictedToSessionPeriod: z.boolean().optional().default(true),
  relativeWeight: z.number().min(0).max(100).optional().nullable(),
});

export const UpdateFormAssignmentDto = z
  .object({
    gradedEvaluators: z.array(GradedEvaluatorDto).optional(),
    accessMode: z.enum(["restricted", "open"]).optional(),
    openEvaluatorsLimit: openEvaluatorsLimitField.optional(),
    restrictedToSessionPeriod: z.boolean().optional(),
    relativeWeight: z.number().min(0).max(100).optional().nullable(),
  })
  .refine((data) => Object.keys(data).some((k) => data[k as keyof typeof data] !== undefined), {
    message: "Nenhum campo para atualizar.",
  });

export const BulkDeleteFormAssignmentsDto = z.object({
  assignmentIds: z.array(objectIdField).min(1, "Informe ao menos um id").max(200),
});

export const BulkUpdateAccessModeDto = z.object({
  assignmentIds: z.array(objectIdField).min(1, "Informe ao menos um id").max(200),
  accessMode: z.enum(["restricted", "open"]),
});

const BulkCreateFormAssignmentItemDto = z.object({
  projectId: objectIdField,
  formId: objectIdField,
  gradedEvaluators: z.array(GradedEvaluatorDto).optional().default([]),
  accessMode: z.enum(["restricted", "open"]).optional().default("restricted"),
  openEvaluatorsLimit: openEvaluatorsLimitField.optional(),
  restrictedToSessionPeriod: z.boolean().optional().default(true),
  relativeWeight: z.number().min(0).max(100).optional().nullable(),
});

export const BulkCreateFormAssignmentsDto = z.object({
  items: z.array(BulkCreateFormAssignmentItemDto).min(1, "Informe ao menos um vínculo").max(200),
});

export type CreateFormAssignmentInput = z.infer<typeof CreateFormAssignmentDto>;
export type UpdateFormAssignmentInput = z.infer<typeof UpdateFormAssignmentDto>;
export type BulkDeleteFormAssignmentsInput = z.infer<typeof BulkDeleteFormAssignmentsDto>;
export type BulkCreateFormAssignmentsInput = z.infer<typeof BulkCreateFormAssignmentsDto>;
export type BulkCreateFormAssignmentItemInput = z.infer<typeof BulkCreateFormAssignmentItemDto>;
