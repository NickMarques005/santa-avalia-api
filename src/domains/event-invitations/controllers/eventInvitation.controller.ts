import { Request, Response } from "express";
import { Types } from "mongoose";
import { asyncHandler } from "@utils/handlers/async/asyncHandler";
import {
  handleSuccess,
  handleError,
} from "@utils/handlers/response/responseHandler";
import * as invitationService from "../services/eventInvitation.service";
import {
  InviteMemberDto,
  RespondToInvitationDto,
} from "../dtos/eventInvitation.dto";

export const eventInvitationController = {
  // POST /events/:id/members/invite — organizer convida usuário
  inviteMember: asyncHandler(async (req: Request, res: Response) => {
    try {
      const event = req.event!;
      const requesterId = req.user!.uid;
      const { userId } = InviteMemberDto.parse(req.body);
      const invitation = await invitationService.createInvite(
        event,
        requesterId,
        new Types.ObjectId(userId),
      );
      return handleSuccess({
        res,
        status: 201,
        message: "Convite enviado",
        data: invitation,
        type: "invitation",
      });
    } catch (error: any) {
      return handleError({
        res,
        status: error.statusCode || 500,
        error: error.message || "Erro ao enviar convite",
      });
    }
  }),

  // POST /events/:id/join — usuário solicita entrada
  requestJoin: asyncHandler(async (req: Request, res: Response) => {
    try {
      const event = req.event!;
      const requesterId = req.user!.uid;
      const result = await invitationService.createJoinRequest(
        event,
        requesterId,
      );
      const status = (result as any).joined ? 200 : 201;
      const message = (result as any).joined
        ? "Você entrou no evento"
        : "Solicitação enviada";
      return handleSuccess({
        res,
        status,
        message,
        data: result,
        type: "invitation",
      });
    } catch (error: any) {
      return handleError({
        res,
        status: error.statusCode || 500,
        error: error.message || "Erro ao solicitar entrada",
      });
    }
  }),

  // PATCH /invitations/:invitationId — usuário responde ao convite/solicitação
  respondToInvitation: asyncHandler(async (req: Request, res: Response) => {
    try {
      const invitationId = req.params.invitationId;
      const userId = req.user!.uid;
      const { response } = RespondToInvitationDto.parse(req.body);
      const updated = await invitationService.respondToInvitation(
        invitationId,
        userId,
        response,
      );
      const message =
        response === "accepted" ? "Convite aceito" : "Convite recusado";
      return handleSuccess({ res, message, data: updated, type: "invitation" });
    } catch (error: any) {
      return handleError({
        res,
        status: error.statusCode || 500,
        error: error.message || "Erro ao responder convite",
      });
    }
  }),
};
