import { Types } from "mongoose";
import { WithDocument } from "../../../types/mongoose/withDocument.types";

/**
 * Campos persistidos para um SavedEvent — "quero encontrar isso de novo
 * depois". Sem createdBy/updatedBy (createdBy seria sempre = userId) e sem
 * soft delete (remover é sempre físico, reversível salvando de novo).
 */
export interface ISavedEvent {
  userId: Types.ObjectId;
  eventId: Types.ObjectId;
}

export type SavedEventDocument = WithDocument<ISavedEvent>;
