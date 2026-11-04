import { Request, Response } from "express";
import { asyncHandler } from "@utils/handlers/async/asyncHandler";
import { handleSuccess } from "@utils/handlers/response/responseHandler";
import * as eventMembersService from "../services/eventMembers.service";
import { AddEventMembersDto, ListEventMembersQuerySchema } from "../dtos/eventMembers.dto";

export const eventMembersController = {
  // GET /:id/members — lista paginada, com busca e filtro por role(s); meta.counts = membros por categoria
  listMembers: asyncHandler(async (req: Request, res: Response) => {
    const query = ListEventMembersQuerySchema.parse(req.query);
    const result = await eventMembersService.listMembersPaginated(req.event!, query);
    return handleSuccess({
      res,
      message: "Membros do evento",
      data: result.items,
      type: "members",
      meta: {
        page: result.page,
        limit: result.limit,
        total: result.total,
        totalPages: result.totalPages,
        counts: result.counts,
      },
    });
  }),

  // GET /:id/members/engagement — métricas de engajamento semanal (badge de resumo)
  getEngagement: asyncHandler(async (req: Request, res: Response) => {
    const result = await eventMembersService.getMemberEngagement(req.event!);
    return handleSuccess({
      res,
      message: "Engajamento dos membros",
      data: result,
      type: "member-engagement",
    });
  }),

  // POST /:id/members — adição direta (requer settings.registration.allowDirectAdd)
  addMembers: asyncHandler(async (req: Request, res: Response) => {
    const { members } = AddEventMembersDto.parse(req.body);
    const result = await eventMembersService.addMembersDirect(
      req.event!,
      req.user!.uid,
      members,
    );
    return handleSuccess({
      res,
      message: "Membros adicionados",
      data: result,
      type: "members",
    });
  }),

  // DELETE /:id/members/:memberId — remove membro (requer canManageMembers ou organizer)
  removeMember: asyncHandler(async (req: Request, res: Response) => {
    const targetMemberId = req.params.memberId;
    const updated = await eventMembersService.removeMember(
      req.event!,
      req.user!.uid,
      targetMemberId,
    );
    return handleSuccess({
      res,
      message: "Membro removido",
      data: updated,
      type: "event",
    });
  }),

  // POST /:id/organizers — promove membro a organizer (body: { memberId })
  setOrganizer: asyncHandler(async (req: Request, res: Response) => {
    const targetMemberId = String(req.body?.memberId ?? "");
    const updated = await eventMembersService.setOrganizer(
      req.event!,
      req.user!.uid,
      targetMemberId,
    );
    return handleSuccess({
      res,
      message: "Organizador adicionado",
      data: updated,
      type: "event",
    });
  }),

  // DELETE /:id/organizers/:memberId — remove role de organizer
  removeOrganizer: asyncHandler(async (req: Request, res: Response) => {
    const targetMemberId = req.params.memberId;
    const updated = await eventMembersService.removeOrganizer(
      req.event!,
      req.user!.uid,
      targetMemberId,
    );
    return handleSuccess({
      res,
      message: "Organizador removido",
      data: updated,
      type: "event",
    });
  }),

  // DELETE /:id/leave — usuário sai do evento
  leaveEvent: asyncHandler(async (req: Request, res: Response) => {
    const result = await eventMembersService.leaveEvent(req.event!, req.user!.uid);
    return handleSuccess({
      res,
      message: "Você saiu do evento",
      data: result,
      type: "event",
    });
  }),
};
