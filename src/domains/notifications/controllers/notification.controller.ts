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
  EventScopeQueryDTO,
  ReadBatchDTO,
  EventProgressSeenDTO,
} from "../dtos/notification.dto";
import {
  listUnseenEventProgress,
  markEventProgressSeen,
} from "@domains/events/services/eventProgressNotifications.service";
import { listUnseenPopups } from "../services/popupNotifications.service";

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

    const isRead =
      query.isRead !== undefined ? query.isRead === "true" : undefined; // Converte "true"/"false" para booleano ou undefined

    const result = await NotificationService.listForUser(userId, {
      page: query.page,
      limit: query.limit,
      group: query.group,
      isRead,
      eventId: query.eventId,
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

    const { eventId } = EventScopeQueryDTO.parse(req.query);
    const unread = await NotificationService.getUnreadCount(userId, eventId);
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

    const { eventId } = EventScopeQueryDTO.parse(req.query);
    await NotificationService.markAllAsRead(userId, eventId);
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

  listUnseenEventProgress: asyncHandler(async (req: Request, res: Response) => {
    const uid = req.user?.uid;
    if (!uid)
      return handleError({ res, status: 401, error: "Não autenticado." });

    const userId = await resolveMongoUserId(uid);
    if (!userId)
      return handleError({ res, status: 404, error: "Usuário não encontrado." });

    const data = await listUnseenEventProgress(userId);
    return handleSuccess({ res, message: "Avisos de progresso não vistos.", data });
  }),

  markEventProgressSeen: asyncHandler(async (req: Request, res: Response) => {
    const uid = req.user?.uid;
    if (!uid)
      return handleError({ res, status: 401, error: "Não autenticado." });

    const userId = await resolveMongoUserId(uid);
    if (!userId)
      return handleError({ res, status: 404, error: "Usuário não encontrado." });

    const body = EventProgressSeenDTO.parse(req.body);
    await markEventProgressSeen(userId, body.eventId, body.progressKeys);
    return handleSuccess({ res, message: "Avisos de progresso marcados como vistos." });
  }),

  listUnseenPopups: asyncHandler(async (req: Request, res: Response) => {
    const uid = req.user?.uid;
    if (!uid)
      return handleError({ res, status: 401, error: "Não autenticado." });

    const userId = await resolveMongoUserId(uid);
    if (!userId)
      return handleError({ res, status: 404, error: "Usuário não encontrado." });

    const data = await listUnseenPopups(userId);
    return handleSuccess({ res, message: "Avisos em popup não vistos.", data });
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
