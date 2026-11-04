import { Request, Response } from "express";
import { asyncHandler } from "@utils/handlers/async/asyncHandler";
import { handleSuccess } from "@utils/handlers/response/responseHandler";
import * as invitationService from "../services/eventInvitation.service";
import { CreateEntryInviteDto, ListInvitationsQuerySchema } from "../dtos/eventInvitation.dto";

export const eventInvitationController = {
  // POST /events/:id/invitations/entry-request — usuário solicita entrada
  createEntryRequest: asyncHandler(async (req: Request, res: Response) => {
    const result = await invitationService.createEntryRequest(req.event!, req.user!.uid);
    const status = (result as any).joined ? 200 : 201;
    const message = (result as any).joined ? "Você entrou no evento" : "Solicitação enviada";
    return handleSuccess({ res, status, message, data: result, type: "invitation" });
  }),

  // POST /events/:id/invitations/entry-invite — organizador convida usuário
  createEntryInvite: asyncHandler(async (req: Request, res: Response) => {
    const { userId } = CreateEntryInviteDto.parse(req.body);
    const invitation = await invitationService.createEntryInvite(
      req.event!,
      req.user!.uid,
      userId,
    );
    return handleSuccess({
      res,
      status: 201,
      message: "Convite enviado",
      data: invitation,
      type: "invitation",
    });
  }),

  // GET /events/:id/invitations — lista paginada (qualquer membro)
  listInvitations: asyncHandler(async (req: Request, res: Response) => {
    const query = ListInvitationsQuerySchema.parse(req.query);
    const result = await invitationService.listInvitations(req.event!.id, query);
    return handleSuccess({
      res,
      message: "Convites e solicitações do evento",
      data: result.items,
      type: "invitations",
      meta: {
        page: result.page,
        limit: result.limit,
        total: result.total,
        totalPages: result.totalPages,
      },
    });
  }),

  // POST /events/:id/invitations/:invitationId/accept
  acceptInvitation: asyncHandler(async (req: Request, res: Response) => {
    const result = await invitationService.acceptInvitation(
      req.params.invitationId,
      req.user!.uid,
    );
    return handleSuccess({ res, message: "Convite aceito", data: result, type: "invitation" });
  }),

  // POST /events/:id/invitations/:invitationId/reject
  rejectInvitation: asyncHandler(async (req: Request, res: Response) => {
    const result = await invitationService.rejectInvitation(
      req.params.invitationId,
      req.user!.uid,
    );
    return handleSuccess({ res, message: "Convite recusado", data: result, type: "invitation" });
  }),

  // DELETE /events/:id/invitations/:invitationId — cancela entry_invite pendente
  cancelInvitation: asyncHandler(async (req: Request, res: Response) => {
    await invitationService.cancelInvitation(req.params.invitationId, req.user!.uid);
    return handleSuccess({ res, message: "Convite cancelado", data: null, type: "invitation" });
  }),

  // POST /events/:id/invitations/:invitationId/resend
  resendInvitation: asyncHandler(async (req: Request, res: Response) => {
    const result = await invitationService.resendInvitation(
      req.params.invitationId,
      req.user!.uid,
    );
    return handleSuccess({
      res,
      message: "Convite reenviado",
      data: result,
      type: "invitation",
    });
  }),
};
