// src/domains/admin/helpers/adminUser.helpers.ts
import { UserDocument } from "@app-types/models/user.model.types";
import { AdminUserResponseDto } from "../dtos/response/adminUserManagement.dto";
import { providersService } from "@domains/auth/services/providers.service";
import { findRecentEventsByUserId } from "./adminUserEvents.helper";
import { ProviderId } from "@app-types/provider/provider.types";
import { logError } from "@utils/errors/log/logError";

const getProvidersForUser = async (uid?: string): Promise<ProviderId[]> => {
  if (!uid) return [];

  try {
    const result = await providersService.getLinkedProviders(uid);
    return result.providers as ProviderId[];
  } catch (error: any) {
    // Fallback defensivo para usuários legados criados antes da conta Firebase
    // real ser gerada na criação por admin
    if (error?.errorInfo?.code === "auth/user-not-found") return [];
    logError(error);
    return [];
  }
};

/**
 * Mapeia um documento Mongoose (lean ou não) para o DTO de resposta do admin.
 * Centraliza a formatação para garantir consistência em todos os endpoints.
 *
 * IMPORTANTE: Esta função agora é assíncrona devido às buscas de providers e events.
 */
export const mapToAdminUserDto = async (
  user: Record<string, any>,
): Promise<AdminUserResponseDto> => {
  const userId = user._id?.toString() ?? "";
  const uid = user.uid ?? "";

  // Busca paralela de providers e eventos recentes
  const [providers, recentEvents] = await Promise.all([
    getProvidersForUser(uid),
    findRecentEventsByUserId(userId, 3),
  ]);

  return {
    id: userId,
    uid,
    name: user.name ?? "",
    username: user.username ?? "",
    email: user.email ?? "",
    role: user.role ?? null,
    status: user.status,
    avatar: user.avatar ?? "",
    isEmailVerified: user.isEmailVerified ?? false,
    createdAt: user.createdAt,
    updatedAt: user.updatedAt,
    providers,
    recentEvents,
  };
};

/**
 * Calcula o skip a partir de page e limit para paginação offset-based.
 */
export const calcSkip = (page: number, limit: number): number =>
  (page - 1) * limit;

/**
 * Clamp de limit para não ultrapassar o máximo permitido.
 */
export const clampLimit = (limit: number, max: number): number =>
  Math.min(Math.max(1, limit), max);
