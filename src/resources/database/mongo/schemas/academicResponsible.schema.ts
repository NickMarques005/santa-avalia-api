import { Schema } from "mongoose";
import { AcademicResponsible } from "@app-types/shared/academicResponsible.types";

/**
 * Subschema embutido (sem _id próprio no array) reaproveitado por
 * Discipline (evento) e Template_Discipline.
 */
export const academicResponsibleSchema = new Schema<AcademicResponsible>(
  {
    id: { type: String, default: null },
    name: { type: String, required: true },
    avatarUrl: { type: String, default: null },
    avatarImageId: { type: String, default: null },
    username: { type: String, default: null },
  },
  { _id: false },
);
