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
    // Slug público (RDN de slugs): não é `required` porque projetos anteriores à feature só o
    // recebem no backfill; a unicidade vem do índice parcial abaixo.
    slug: { type: String },
    slugHistorico: { type: [String], default: [] },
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
    submissionDate: { type: Date, required: false },
    // Nota consolidada do projeto na escala de exibição — DENORMALIZADA de `project_results` (Fase 4b) para ordenar/relatar
    // sem junção. Só quem escreve é a consolidação; `null` = ainda sem formulário com nota (nunca 0 por ausência).
    totalGrade: { type: Number, default: null },
    totalGradeUpdatedAt: { type: Date, default: null },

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

// Slug único globalmente (a rota pública é /projetos/:slug). Índice PARCIAL: documentos sem slug
// (anteriores ao backfill) não entram, então o índice pode ser criado antes de rodar a migração.
ProjectSchema.index(
  { slug: 1 },
  { unique: true, partialFilterExpression: { slug: { $type: "string" } } },
);
// Resolução de links antigos (slug renomeado → canonicalSlug).
ProjectSchema.index({ slugHistorico: 1 });

export const ProjectModel: Model<ProjectDocument> = model<ProjectDocument>(
  "Project",
  ProjectSchema,
);
