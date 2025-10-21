import { Types } from "mongoose";
import { WithDocument } from "./generic.model.types";

export interface AuditFields {
  createdBy?: Types.ObjectId | null;
  updatedBy?: Types.ObjectId | null;
}

/**
 * Documento auditável: combina WithDocument + AuditFields
 */
export type AuditableDocument<T> = WithDocument<T> & AuditFields;