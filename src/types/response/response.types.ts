import { Response } from "express";

export type ErrorCode =
  | "SESSION_EXPIRED"
  | "UNAUTHORIZED_ROLE"
  | "TOO_MANY_REQUESTS"
  | "USER_NOT_FOUND"
  | "NOT_ORGANIZER"
  | "INSUFFICIENT_EVENT_PERMISSION"
  | "ACCOUNT_INACTIVE";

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