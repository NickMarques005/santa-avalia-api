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
    eventId: { type: Schema.Types.ObjectId, ref: "Event", required: true },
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
    // Status do projeto
    status: {
      type: String,
      enum: ["draft", "submitted", "presented", "not_presented"],
      default: "draft",
    },
    submissionDate: { type: Date, required: false },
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
