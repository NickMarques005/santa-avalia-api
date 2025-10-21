export interface UserSessionData {
  uid: string;
  sessionId: string;
  ipAddress: string;
  userAgent: string;
  isRevoked: boolean;
  createdAt?: Date;
  updatedAt?: Date;
  lastAccess: Date;
  deviceLocation?: string;
}

export interface StoredUserSession extends UserSessionData {
  _id: string;
}

export interface FormattedUserSession {
  id: string;
  sessionId: string;
  signedIn: Date;
  lastAccess: Date;
  isCurrent: boolean;
  isRevoked: boolean;
  deviceType: "desktop" | "mobile";
  deviceName: string;
  deviceLocation?: string;
  ipAddress: string;
}
