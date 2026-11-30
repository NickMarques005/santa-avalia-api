import { Document, Types } from "mongoose";

export type WithDocument<T> = T & Document<Types.ObjectId> & {
  createdAt: Date;
  updatedAt: Date;
};