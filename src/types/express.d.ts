declare namespace Express {
  interface Request {
    user?: {
      uid: string;
      email?: string;
      role: string;
      status: string;
    };
    currentSession?: any;
    event?: import("@app-types/features/event/event.types").AcademicEvent;
  }
}