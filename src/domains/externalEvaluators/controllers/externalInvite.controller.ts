import { Request, Response } from "express";
import { asyncHandler } from "@utils/handlers/async/asyncHandler";
import { handleSuccess } from "@utils/handlers/response/responseHandler";
import { CreateExternalInviteDto } from "../dtos/externalInvite.dto";
import {
    InviteContextRef,
    createExternalInviteService,
    listExternalInvitesService,
    listExternalInviteTargetsService,
    regenerateExternalInviteService,
    revokeExternalInviteService,
} from "../services/externalInvite.service";

/** Evento: montado sob /events/:eventId (req.event via loadEvent). Apresentação: sob /presentations/:id. */
const contextOf = (req: Request): InviteContextRef =>
    req.event ? { kind: "event", event: req.event } : { kind: "presentation", presentationId: req.params.id };

export const externalInviteController = {
    list: asyncHandler(async (req: Request, res: Response) => {
        const data = await listExternalInvitesService(contextOf(req), req.user!.uid);
        return handleSuccess({ res, data, type: "external-invite" });
    }),

    targets: asyncHandler(async (req: Request, res: Response) => {
        const data = await listExternalInviteTargetsService(contextOf(req), req.user!.uid);
        return handleSuccess({ res, data, type: "external-invite" });
    }),

    create: asyncHandler(async (req: Request, res: Response) => {
        const input = CreateExternalInviteDto.parse(req.body);
        const data = await createExternalInviteService(contextOf(req), req.user!.uid, input);
        return handleSuccess({ res, status: 201, message: "Convite enviado", data, type: "external-invite" });
    }),

    revoke: asyncHandler(async (req: Request, res: Response) => {
        const data = await revokeExternalInviteService(contextOf(req), req.user!.uid, req.params.inviteId);
        return handleSuccess({ res, message: "Convite revogado", data, type: "external-invite" });
    }),

    regenerate: asyncHandler(async (req: Request, res: Response) => {
        const data = await regenerateExternalInviteService(contextOf(req), req.user!.uid, req.params.inviteId);
        return handleSuccess({ res, message: "Novo link gerado e reenviado", data, type: "external-invite" });
    }),
};
