declare namespace Express {
  interface Request {
    user?: {
      uid: string;
      email?: string;
      /** Claim do Firebase — só vem nas sessões validadas por `optionalAuthMiddleware` (claims completos). */
      email_verified?: boolean;
      role: string;
      status: string;
    };
    currentSession?: import("@app-types/user/session.types").StoredUserSession;
    event?: import("@app-types/features/event/event.types").AcademicEvent;
  }
}