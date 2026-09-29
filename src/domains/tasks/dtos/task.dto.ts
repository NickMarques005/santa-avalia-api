import { z } from "zod";

const TaskRelatedDto = z
  .object({
    type: z.enum(["event", "project", "form", "form-builder", "evaluation", "report"]),
    id: z.string().min(1),
    label: z.string().max(200).optional(),
  })
  .nullable()
  .optional();

const TaskChecklistItemDto = z.object({
  id: z.string().min(1),
  label: z.string().min(1).max(200),
  done: z.boolean().default(false),
});

export const CreateTaskDto = z
  .object({
    title: z.string().min(1, "Título obrigatório").max(200),
    description: z.string().max(2000).optional(),
    priority: z.enum(["low", "medium", "high", "critical"]).optional(),
    dueDate: z.string().datetime().nullable().optional(),
    scope: z.enum(["personal", "event", "project"]),
    eventId: z.string().optional(),
    projectId: z.string().optional(),
    assignees: z.array(z.string().min(1)).max(50).optional(),
    related: TaskRelatedDto,
    checklist: z.array(TaskChecklistItemDto).max(50).optional(),
  })
  .refine((d) => d.scope !== "personal" || !d.eventId, {
    message: "Tarefa pessoal não pode ter eventId.",
    path: ["eventId"],
  })
  .refine((d) => d.scope !== "personal" || !d.projectId, {
    message: "Tarefa pessoal não pode ter projectId.",
    path: ["projectId"],
  })
  .refine((d) => d.scope !== "personal" || !d.assignees?.length, {
    message: "Tarefa pessoal não pode ter assignees.",
    path: ["assignees"],
  })
  .refine((d) => d.scope === "personal" || !!d.eventId, {
    message: "eventId obrigatório para escopo event/project.",
    path: ["eventId"],
  })
  .refine((d) => d.scope !== "project" || !!d.projectId, {
    message: "projectId obrigatório para escopo project.",
    path: ["projectId"],
  })
  .refine((d) => d.scope === "project" || !d.projectId, {
    message: "projectId só é válido para escopo project.",
    path: ["projectId"],
  });

export const UpdateTaskDto = z
  .object({
    title: z.string().min(1).max(200).optional(),
    description: z.string().max(2000).nullable().optional(),
    priority: z.enum(["low", "medium", "high", "critical"]).nullable().optional(),
    dueDate: z.string().datetime().nullable().optional(),
    // só faz sentido para scope !== "personal" — validado no service, que
    // conhece o scope atual da task (o DTO de update não recebe scope).
    assignees: z.array(z.string().min(1)).max(50).optional(),
    related: TaskRelatedDto,
    checklist: z.array(TaskChecklistItemDto).max(50).optional(),
  })
  .refine((data) => Object.keys(data).some((k) => data[k as keyof typeof data] !== undefined), {
    message: "Nenhum campo para atualizar.",
  });

export const UpdateTaskStatusDto = z.object({
  status: z.enum(["todo", "in_progress", "blocked", "done", "cancelled"]),
});

export const UpdateTaskChecklistItemDto = z.object({
  done: z.boolean(),
});

export type CreateTaskInput = z.infer<typeof CreateTaskDto>;
export type UpdateTaskInput = z.infer<typeof UpdateTaskDto>;
export type UpdateTaskStatusInput = z.infer<typeof UpdateTaskStatusDto>;
export type UpdateTaskChecklistItemInput = z.infer<typeof UpdateTaskChecklistItemDto>;
