import { Request, Response } from "express";
import { Types } from "mongoose";
import { asyncHandler } from "@utils/handlers/async/asyncHandler";
import {
  handleSuccess,
  handleError,
} from "@utils/handlers/response/responseHandler";
import { NotificationService } from "../services/notification.service";
import { UserModel } from "@domains/users/models/user.model";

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

    const page = Number(req.query.page) || 1;
    const limit = Number(req.query.limit) || 20;

    const result = await NotificationService.listForUser(userId, {
      page,
      limit,
    });
    return handleSuccess({
      res,
      message: "Notificações listadas.",
      data: result,
    });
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
