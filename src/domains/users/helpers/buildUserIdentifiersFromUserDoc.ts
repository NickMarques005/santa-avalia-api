import { UserData } from "@app-types/user/user.types";
import { Types } from "mongoose";

export const buildUserIdentifiersFromUserDoc = (user: UserData & { _id?: any }) => {
  const identifiers: Array<string | Types.ObjectId> = [];
  if (!user) return identifiers;
  if (user.uid) identifiers.push(String(user.uid));
  if (user._id) identifiers.push(user._id);
  return Array.from(new Set(identifiers));
}