import { Request, Response } from "express";
import { asyncHandler } from "@utils/handlers/async/asyncHandler";
import { handleSuccess } from "@utils/handlers/response/responseHandler";
import { FormRevisionService } from "../services/formRevision.service";
import { OpenFormRevisionDto, PublishFormRevisionDto, UpdateFormRevisionDraftDto } from "../dtos/formRevision.dto";

/** Revisão do form publicado — `/events/:eventId/forms/:id/revision` (o serviço confere que o form é deste evento). */
export const formRevisionController = {
    get: asyncHandler(async (req: Request, res: Response) => {
        const data = await FormRevisionService.get(req.params.id, req.params.eventId);
        return handleSuccess({ res, data, type: "form" });
    }),

    pausePreview: asyncHandler(async (req: Request, res: Response) => {
        const data = await FormRevisionService.pausePreview(req.params.id, req.params.eventId);
        return handleSuccess({ res, data, type: "form" });
    }),

    diff: asyncHandler(async (req: Request, res: Response) => {
        const data = await FormRevisionService.diff(req.params.id, req.params.eventId);
        return handleSuccess({ res, data, type: "form" });
    }),

    open: asyncHandler(async (req: Request, res: Response) => {
        const dto = OpenFormRevisionDto.parse(req.body);
        const data = await FormRevisionService.open(req.params.id, req.params.eventId, req.user!.uid, dto);
        return handleSuccess({ res, message: "Revisão aberta", data, type: "form" });
    }),

    updateDraft: asyncHandler(async (req: Request, res: Response) => {
        const dto = UpdateFormRevisionDraftDto.parse(req.body);
        const data = await FormRevisionService.updateDraft(req.params.id, req.params.eventId, req.user!.uid, dto as never);
        return handleSuccess({ res, data, type: "form" });
    }),

    discard: asyncHandler(async (req: Request, res: Response) => {
        const data = await FormRevisionService.discard(req.params.id, req.params.eventId, req.user!.uid);
        return handleSuccess({ res, message: "Revisão descartada", data, type: "form" });
    }),

    publish: asyncHandler(async (req: Request, res: Response) => {
        const dto = PublishFormRevisionDto.parse(req.body);
        const data = await FormRevisionService.publish(req.params.id, req.params.eventId, req.user!.uid, dto);
        return handleSuccess({ res, message: "Revisão publicada", data, type: "form" });
    }),
};
