import { Model, Schema, model } from "mongoose";
import { ProjectSessionAssignmentDocument } from "@app-types/models/eventSession.model.types";

const projectSessionAssignmentSchema = new Schema<ProjectSessionAssignmentDocument>(
  {
    eventId: { type: Schema.Types.ObjectId, ref: "Academic_Event", required: true },
    // Único: um FormAssignment pertence a no máximo 1 designação ativa por
    // vez (RDN Sessões do Evento, seção 3).
    formAssignmentId: { type: Schema.Types.ObjectId, ref: "Form_Assignment", required: true, unique: true },
    eventSessionId: { type: Schema.Types.ObjectId, ref: "Event_Session", required: true },
  },
  { timestamps: true },
);

projectSessionAssignmentSchema.index({ eventId: 1 });
projectSessionAssignmentSchema.index({ eventSessionId: 1 });

export const ProjectSessionAssignmentModel: Model<ProjectSessionAssignmentDocument> =
  model<ProjectSessionAssignmentDocument>(
    "Project_Session_Assignment",
    projectSessionAssignmentSchema,
    "project_session_assignments",
  );

export default ProjectSessionAssignmentModel;
