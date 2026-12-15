import { z } from "zod";
import { Types } from "mongoose";
import { AWARD_ICONS, AWARD_RULE_TYPES } from "../models/award.model.types";

const objectId = z.string().refine((value) => Types.ObjectId.isValid(value), "ID inválido.");
const ids = z.array(objectId).max(500).transform((list) => [...new Set(list)]);

const AwardBody = z.object({
  name: z.string().trim().min(1, "Dê um nome à premiação.").max(80),
  description: z.string().trim().max(500).nullish().transform((value) => value || null),
  icon: z.enum(AWARD_ICONS).default("trophy"),
  rule: z
    .object({
      type: z.enum(AWARD_RULE_TYPES),
      minPercentage: z.number().min(0).max(100).nullish().transform((value) => value ?? null),
      disciplineIds: ids.default([]),
    })
    .refine((rule) => rule.type !== "minGrade" || rule.minPercentage !== null, {
      message: "Informe a nota mínima.",
      path: ["minPercentage"],
    }),
  includedProjectIds: ids.default([]),
  excludedProjectIds: ids.default([]),
});

export const CreateAwardDto = AwardBody;
export const UpdateAwardDto = AwardBody;
export const ReorderAwardsDto = z.object({ ids: z.array(objectId).min(1).max(50) });

export type AwardInput = z.infer<typeof AwardBody>;
