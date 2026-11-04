export interface UserSessionData {
  uid: string;
  sessionId: string;
  ipAddress: string;
  userAgent: string;
  expiresAt: Date;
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
  expiresAt: Date;
  isCurrent: boolean;
  deviceType: "desktop" | "mobile" | "tablet" | "unknown";
  browser?: string;
  browserVersion?: string;
  os?: string;
  osVersion?: string;
  deviceLocation?: string;
  ipAddress: string;
}
