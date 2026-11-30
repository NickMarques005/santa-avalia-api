import { WithDocument } from "../../../types/mongoose/withDocument.types";

export interface IUserSession {
  uid: string;
  sessionId: string;
  ipAddress: string;
  userAgent: string;
  expiresAt: Date;
  deviceLocation?: string;
  createdAt: Date;
  updatedAt: Date;
  lastAccess: Date;
}

export type UserSessionDocument = WithDocument<IUserSession>
