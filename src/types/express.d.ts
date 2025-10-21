declare namespace Express {
  interface Request {
    user?: {
      uid: string;
      email?: string;
      role?: string; // ou UserRoleType, se der para importar sem erro
    };
    currentSession?: any; // ou UserSessionData
  }
}