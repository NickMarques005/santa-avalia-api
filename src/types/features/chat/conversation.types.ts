import { UserRoleType } from "@app-types/user/role.types";

export interface ConversationData {
  id: string;
  eventId: string;
  title: string;
  description?: string;
  allowedReaderIds: string[];
  allowedWriterIds: string[];
  allowedReaderRoles: UserRoleType[];
  allowedWriterRoles: UserRoleType[];
  isPrivate: boolean;
  createdBy: string;
  createdAt: string;
  updatedAt?: string;
}
