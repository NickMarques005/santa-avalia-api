import { UserRoleType } from "@app-types/user/role.types";
import { Types } from "mongoose";
import { WithDocument } from "./generic.model.types";

export interface IEventGroupChat {
  _id?: Types.ObjectId;
  eventId: string;
  title: string;
  description?: string;

  allowedReaderIds: string[];
  allowedWriterIds: string[];

  allowedReaderRoles: UserRoleType[];
  allowedWriterRoles: UserRoleType[];

  isPrivate: boolean;

  createdBy: string;
  createdAt: Date;
  updatedAt?: Date;
}

export type EventGroupChatDocument = WithDocument<IEventGroupChat>;