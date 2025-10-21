import { WithDocument } from "./generic.model.types";

export interface IUserSession {
  uid: string;
  sessionId: string;
  ipAddress: string;
  userAgent: string;
  isRevoked: boolean;
  deviceLocation?: string;
  createdAt: Date;
  updatedAt: Date;
  lastAccess: Date;
}

export type UserSessionDocument = WithDocument<IUserSession>
