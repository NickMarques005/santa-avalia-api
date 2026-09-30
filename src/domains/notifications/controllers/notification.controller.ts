import { Request, Response } from "express";
import { Types } from "mongoose";
import { asyncHandler } from "@utils/handlers/async/asyncHandler";
import {
  handleSuccess,
  handleError,
} from "@utils/handlers/response/responseHandler";
import { NotificationService } from "../services/notification.service";
import { UserModel } from "@domains/users/models/user.model";
import {
  ListNotificationsQueryDTO,
  ReadBatchDTO,
  VALID_NOTIFICATION_TYPES,
} from "../dtos/notification.dto";
import { NotificationType } from "@app-types/features/notification/notification.types";

const resolveMongoUserId = async (
  uid: string,
): Promise<Types.ObjectId | null> => {
  const user = await UserModel.findOne({ uid }).select("_id").lean();
  return user ? new Types.ObjectId(user._id.toString()) : null;
};

export const notificationController = {
  listNotifications: asyncHandler(async (req: Request, res: Response) => {
    const uid = req.user?.uid;
    if (!uid)
      return handleError({ res, status: 401, error: "Não autenticado." });

    const userId = await resolveMongoUserId(uid);
    if (!userId)
      return handleError({
        res,
        status: 404,
        error: "Usuário não encontrado.",
      });

    const query = ListNotificationsQueryDTO.parse(req.query);

    const types = query.types
      ? (query.types
          .split(",")
          .filter((t) =>
            VALID_NOTIFICATION_TYPES.includes(t as NotificationType),
          ) as NotificationType[])
      : undefined;

    const isRead =
      query.isRead !== undefined ? query.isRead === "true" : undefined; // Converte "true"/"false" para booleano ou undefined

    const result = await NotificationService.listForUser(userId, {
      page: query.page,
      limit: query.limit,
      types,
      isRead,
    });
    return handleSuccess({
      res,
      message: "Notificações listadas.",
      data: result.notifications,
      meta: result.meta,
    });
  }),

  getUnreadCount: asyncHandler(async (req: Request, res: Response) => {
    const uid = req.user?.uid;
    if (!uid)
      return handleError({ res, status: 401, error: "Não autenticado." });

    const userId = await resolveMongoUserId(uid);
    if (!userId)
      return handleError({ res, status: 404, error: "Usuário não encontrado." });

    const unread = await NotificationService.getUnreadCount(userId);
    return handleSuccess({ res, message: "Contagem de não lidas.", data: { unread } });
  }),

  getNotificationById: asyncHandler(async (req: Request, res: Response) => {
    const uid = req.user?.uid;
    if (!uid)
      return handleError({ res, status: 401, error: "Não autenticado." });

    const userId = await resolveMongoUserId(uid);
    if (!userId)
      return handleError({ res, status: 404, error: "Usuário não encontrado." });

    const data = await NotificationService.getById(String(req.params.id), userId);
    return handleSuccess({ res, message: "Notificação encontrada.", data });
  }),

  markAsRead: asyncHandler(async (req: Request, res: Response) => {
    const uid = req.user?.uid;
    if (!uid)
      return handleError({ res, status: 401, error: "Não autenticado." });

    const userId = await resolveMongoUserId(uid);
    if (!userId)
      return handleError({
        res,
        status: 404,
        error: "Usuário não encontrado.",
      });

    const { id } = req.params;
    await NotificationService.markAsRead(id, userId);
    return handleSuccess({ res, message: "Notificação marcada como lida." });
  }),

  markAllAsRead: asyncHandler(async (req: Request, res: Response) => {
    const uid = req.user?.uid;
    if (!uid)
      return handleError({ res, status: 401, error: "Não autenticado." });

    const userId = await resolveMongoUserId(uid);
    if (!userId)
      return handleError({
        res,
        status: 404,
        error: "Usuário não encontrado.",
      });

    await NotificationService.markAllAsRead(userId);
    return handleSuccess({
      res,
      message: "Todas as notificações marcadas como lidas.",
    });
  }),

  markBatchAsRead: asyncHandler(async (req: Request, res: Response) => {
    const uid = req.user?.uid;
    if (!uid)
      return handleError({ res, status: 401, error: "Não autenticado." });

    const userId = await resolveMongoUserId(uid);
    if (!userId)
      return handleError({
        res,
        status: 404,
        error: "Usuário não encontrado.",
      });

    const body = ReadBatchDTO.parse(req.body);
    await NotificationService.markBatchAsRead(body.ids, userId);
    return handleSuccess({ res, message: "Notificações marcadas como lidas." });
  }),

  deleteNotification: asyncHandler(async (req: Request, res: Response) => {
    const uid = req.user?.uid;
    if (!uid)
      return handleError({ res, status: 401, error: "Não autenticado." });

    const userId = await resolveMongoUserId(uid);
    if (!userId)
      return handleError({
        res,
        status: 404,
        error: "Usuário não encontrado.",
      });

    const { id } = req.params;
    await NotificationService.deleteNotification(id, userId);
    return handleSuccess({ res, message: "Notificação removida." });
  }),
};
