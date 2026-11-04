import { Request, Response } from "express";
import { asyncHandler } from "@utils/handlers/async/asyncHandler";
import { handleSuccess } from "@utils/handlers/response/responseHandler";
import { sessionService } from "../services/session.service";

export const sessionController = {
  getAll: asyncHandler(async (req: Request, res: Response) => {
    const uid = req.user?.uid;
    const currentSessionId = req.currentSession?.sessionId;

    const sessions = await sessionService.getUserSessions(uid, currentSessionId);

    return handleSuccess({
      res,
      message: "Sessões ativas obtidas com sucesso.",
      data: sessions,
    });
  }),

  revokeOne: asyncHandler(async (req: Request, res: Response) => {
    const uid = req.user?.uid;
    const { sessionId } = req.params;

    await sessionService.revokeSession(uid!, sessionId, req.currentSession?.sessionId);

    return handleSuccess({
      res,
      message: "Sessão revogada com sucesso.",
    });
  }),

  revokeAllExceptCurrent: asyncHandler(async (req: Request, res: Response) => {
    const uid = req.user?.uid;
    await sessionService.revokeAllOtherSessions(uid!, req.currentSession!.sessionId);

    return handleSuccess({
      res,
      message: "Sessões revogadas com sucesso, exceto a atual.",
    });
  }),
};
