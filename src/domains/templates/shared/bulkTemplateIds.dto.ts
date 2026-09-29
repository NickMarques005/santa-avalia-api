import { z } from "zod";

// Compartilhado entre discipline/form templates — mesmo padrão de
// DeleteManyDisciplinesDto (discipline.dto.ts), usado tanto pro bulk-archive
// quanto pro bulk-delete de templates, independente do tipo.
export const BulkTemplateIdsDto = z.object({
  ids: z.array(z.string().min(1)).min(1, "Informe ao menos um id").max(50),
});

export type BulkTemplateIdsInput = z.infer<typeof BulkTemplateIdsDto>;
