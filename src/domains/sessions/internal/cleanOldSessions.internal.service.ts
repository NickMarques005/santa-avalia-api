import { UserSessionModel } from "../models/session.model";

/**
 * Remove sessões não revogadas com `lastAccess` há mais de 30 dias.
 */
export const cleanOldSessions = async (): Promise<number> => {
  const cutoffDate = new Date();
  cutoffDate.setDate(cutoffDate.getDate() - 30);

  const result = await UserSessionModel.deleteMany({
    lastAccess: { $lt: cutoffDate },
    isRevoked: true, // apenas limpa se já estiver revogada
  });

  return result.deletedCount || 0;
};