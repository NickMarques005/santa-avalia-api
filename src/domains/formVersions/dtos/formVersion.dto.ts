import { z } from "zod";
import { FormHeaderDto, FormScoringDto, FormSnapshotDto, FormThemeDto } from "@domains/forms/dtos/form.dto";

const FormVersionSectionDto = z.record(z.string(), z.unknown());

export const CreateFormVersionDto = z.object({
  title: z.string().min(1, "Título obrigatório"),
  sections: z.array(FormVersionSectionDto),
  header: FormHeaderDto.optional(),
  theme: FormThemeDto.optional(),
  settings: z.record(z.string(), z.unknown()).optional(),
  scoring: FormScoringDto.optional(),
  // url + imageId (temp, se acabou de ser capturado, ou já permanente, se
  // reaproveitando o asset atual do Form sem mudança visual) — ver
  // `createFormVersionService`.
  formSnapshot: FormSnapshotDto.optional(),
  trigger: z.enum(["publish", "periodic", "manual", "leave"]),
});

export type CreateFormVersionInput = z.infer<typeof CreateFormVersionDto>;
