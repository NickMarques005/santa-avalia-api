import { z } from "zod";

export const FormThemeColorDto = z.enum([
  "blue",
  "purple",
  "wine",
  "red",
  "orange",
  "white",
  "green",
  "teal",
  "indigo",
  "yellow",
]);

export const FormThemeDto = z.object({
  color: FormThemeColorDto.optional(),
});

/**
 * Espelha `FormScoringConfig` do frontend; todos os campos ficam opcionais
 * por tolerância, mesmo padrão relaxado de `FormThemeDto`.
 */
export const FormScoringDto = z.object({
  enabled: z.boolean().optional(),
  maxScore: z.number().optional(),
  scale: z.object({ min: z.number(), max: z.number() }).optional(),
  autoDistribute: z.boolean().optional(),
  showPointsPreview: z.boolean().optional(),
});

/**
 * Espelha `FormHeader` do frontend — `title`/`description` são independentes
 * de `Form.title`/`description` de topo (confirmado lendo o store real do
 * frontend), não uma duplicação a resolver.
 */
export const FormHeaderDto = z.object({
  title: z.string().optional(),
  description: z.string().optional(),
  bannerUrl: z.string().optional(),
  bannerImageId: z.string().nullable().optional(),
  imageReferenceUrl: z.string().optional(),
  imageReferenceImageId: z.string().nullable().optional(),
});

/**
 * Contrato do frontend é `Partial<FormSettings>` por design — o painel de
 * criação/edição só expõe algumas configs por vez, o resto fica pra editar
 * depois no Form Builder. O shape real (parcial, em qualquer nível) é
 * validado por `normalizeFormSettings` (form.settings.schema.ts), que também
 * aplica o merge com defaults/settings atual antes de persistir.
 */
export const FormSettingsDto = z.record(z.string(), z.unknown());

export const CreateFormDto = z.object({
  title: z.string().min(1, "Título obrigatório").max(200),
  description: z.string().max(2000).optional(),
  theme: FormThemeDto.optional(),
  settings: FormSettingsDto.optional(),
  scoring: FormScoringDto.optional(),
  header: FormHeaderDto.optional(),
});

/**
 * Estrutura completa (sections/content) — só entra no PATCH pra forms
 * `type:"single"`. Shape solto por design, mesmo padrão de
 * `FormSettingsDto` — a validação real de estrutura já é feita pelo schema
 * Mongoose (`formSectionSchema`) no `updateById`.
 */
export const FormSectionDto = z.record(z.string(), z.unknown());

/** Espelha `formSnapshotSchema` (form.model.ts) — url + imageId (temp ou definitivo), mesmo padrão de `Project.image`. */
export const FormSnapshotDto = z
  .object({
    url: z.string(),
    imageId: z.string().nullable(),
    contentHash: z.string().nullable().optional(),
    sourceHash: z.string().nullable().optional(),
  })
  .nullable();

/**
 * No PATCH, header/tema/pontuação chegam PARCIAIS (só os campos que o cliente mudou) e `null` apaga o campo —
 * cada um vira um `$set`/`$unset` próprio (leafPatch.helper.ts), para colaboradores não se sobrescreverem.
 */
const FormThemePatchDto = z.object({
  color: FormThemeColorDto.nullable().optional(),
});

const FormScoringPatchDto = FormScoringDto.extend({
  enabled: z.boolean().nullable().optional(),
  maxScore: z.number().nullable().optional(),
});

const FormHeaderPatchDto = FormHeaderDto.extend({
  title: z.string().nullable().optional(),
  description: z.string().nullable().optional(),
  bannerUrl: z.string().nullable().optional(),
  imageReferenceUrl: z.string().nullable().optional(),
});

export const UpdateFormDto = z
  .object({
    title: z.string().min(1).max(200).optional(),
    description: z.string().max(2000).optional(),
    theme: FormThemePatchDto.optional(),
    settings: FormSettingsDto.optional(),
    scoring: FormScoringPatchDto.optional(),
    header: FormHeaderPatchDto.optional(),
    sections: z.array(FormSectionDto).optional(),
    formSnapshot: FormSnapshotDto.optional(),
  })
  .refine((data) => Object.keys(data).some((k) => data[k as keyof typeof data] !== undefined), {
    message: "Nenhum campo para atualizar.",
  });

export const DuplicateFormDto = z.object({
  title: z.string().min(1).max(200).optional(),
});

export const AttachToEventsDto = z.object({
  eventIds: z.array(z.string().min(1)).min(1, "Selecione ao menos 1 evento"),
});

export const FromOwnFormDto = z.object({
  sourceFormId: z.string().min(1, "sourceFormId obrigatório"),
});

// Bulk delete/archive — mesmo padrão de DeleteManyDisciplinesDto.
export const BulkFormIdsDto = z.object({
  ids: z.array(z.string().min(1)).min(1, "Informe ao menos um id").max(50),
});

export type CreateFormInput = z.infer<typeof CreateFormDto>;
export type UpdateFormInput = z.infer<typeof UpdateFormDto>;
export type DuplicateFormInput = z.infer<typeof DuplicateFormDto>;
export type AttachToEventsInput = z.infer<typeof AttachToEventsDto>;
export type FromOwnFormInput = z.infer<typeof FromOwnFormDto>;
export type BulkFormIdsInput = z.infer<typeof BulkFormIdsDto>;
