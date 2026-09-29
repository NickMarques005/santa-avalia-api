import { Model, Schema, model } from "mongoose";
import {
  IProjectGroupMember,
  ProjectDocument,
} from "@app-types/models/project.model.types";
import { v4 as uuidv4 } from "uuid";
import { auditPlugin } from "@resources/database/mongo/plugins/audit.plugin";
import { lifecyclePlugin } from "@resources/database/mongo/plugins/lifycycle.plugin";
import { ProjectGroupMember } from "@app-types/features/project/project.types";

const ProjectGroupMemberSchema = new Schema<ProjectGroupMember>(
  {
    id: { type: String, default: uuidv4 },
    name: { type: String, required: true },
    email: { type: String, default: null },
    ra: { type: String, default: null },
    avatar: { type: String, default: null },
    avatarId: { type: String, default: null },
    isLeader: { type: Boolean, default: false },
  },
  { _id: false },
);

const ProjectImageSchema = new Schema(
  {
    url: { type: String, required: true },
    imageId: { type: String, default: null },
  },
  { _id: false },
);

const ProjectSchema = new Schema<ProjectDocument>(
  {
    name: { type: String, required: true },
    description: { type: String },
    image: { type: ProjectImageSchema, default: null },
    groupMembers: {
      type: [ProjectGroupMemberSchema],
      required: true,
      validate: [
        (val: IProjectGroupMember[]) => val.length > 0,
        "É necessário pelo menos um membro no grupo",
      ],
    },
    eventId: { type: Schema.Types.ObjectId, ref: "Academic_Event", required: true },
    // Disciplinas
    disciplineIds: [
      { type: Schema.Types.ObjectId, ref: "Discipline", default: [] },
    ],
    // Formulários para avaliação
    formIds: [{ type: Schema.Types.ObjectId, ref: "Form", default: [] }],
    // Avaliações
    evaluationIds: [
      { type: Schema.Types.ObjectId, ref: "Evaluation", default: [] },
    ],
    // Status do projeto — sempre derivado do agregado de Evaluation, nunca
    // setado manualmente (ver ProjectStatus em project.types.ts).
    status: {
      type: String,
      enum: ["scheduled", "in_progress", "incomplete", "presented", "not_presented"],
      default: "scheduled",
    },
    submissionDate: { type: Date, required: false },

    // Trava de edição — separada do status (que é sempre derivado). Lógica
    // de publicação (validações + efeitos) é implementada na Fase 5.
    isPublished: { type: Boolean, default: false },
    publishedAt: { type: Date, default: null },
  },
  { timestamps: true },
);

// Plugins
ProjectSchema.plugin(lifecyclePlugin);
ProjectSchema.plugin(auditPlugin);

// Índices
// Garante que não existam dois projetos com o mesmo nome dentro de um evento,
// desde que o documento não esteja soft-deleted.
ProjectSchema.index(
  { eventId: 1, name: 1 },
  { unique: true, partialFilterExpression: { isDeleted: false } },
);

export const ProjectModel: Model<ProjectDocument> = model<ProjectDocument>(
  "Project",
  ProjectSchema,
);
