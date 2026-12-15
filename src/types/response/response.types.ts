import { Response } from "express";

export type ErrorCode =
  | "SESSION_EXPIRED"
  | "UNAUTHORIZED_ROLE"
  | "TOO_MANY_REQUESTS"
  | "USER_NOT_FOUND"
  | "NOT_ORGANIZER"
  | "NOT_ORGANIZER_OR_ADMIN"
  | "INSUFFICIENT_EVENT_PERMISSION"
  | "EVENT_ARCHIVED"
  | "ACCOUNT_INACTIVE"
  | "AWAITING_APPROVAL"
  | "INSTITUTIONAL_EMAIL_REQUIRED"
  | "VALIDATION_ERROR";

export interface HandleErrorOptions {
  res: Response;
  status?: number;
  error?: string;
  data?: any;
  code?: ErrorCode;
  meta?: Record<string, any>;
}

export interface HandleSuccessOptions {
  res: Response;
  status?: number;
  message?: string | null;
  data?: any;
  type?: string;
  meta?: Record<string, any>;
}