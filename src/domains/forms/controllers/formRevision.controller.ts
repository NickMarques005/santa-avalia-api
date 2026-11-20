import { Request, Response } from "express";
import { asyncHandler } from "@utils/handlers/async/asyncHandler";
import { handleSuccess } from "@utils/handlers/response/responseHandler";
import { FormRevisionService, type FormRevisionScope } from "../services/formRevision.service";
import { OpenFormRevisionDto, PublishFormRevisionDto, UpdateFormRevisionDraftDto } from "../dtos/formRevision.dto";

/**
 * Revisão do form publicado — `/events/:eventId/forms/:id/revision` (form de evento; o serviço confere que é deste
 * evento) e `/forms/:id/revision` (form da biblioteca; o serviço confere `canEditForm`).
 */
const scopeOf = (req: Request): FormRevisionScope =>
    req.params.eventId ? { kind: "event", eventId: req.params.eventId } : { kind: "single", uid: req.user!.uid };

export const formRevisionController = {
    get: asyncHandler(async (req: Request, res: Response) => {
        const data = await FormRevisionService.get(req.params.id, scopeOf(req));
        return handleSuccess({ res, data, type: "form" });
    }),

    pausePreview: asyncHandler(async (req: Request, res: Response) => {
        const data = await FormRevisionService.pausePreview(req.params.id, scopeOf(req));
        return handleSuccess({ res, data, type: "form" });
    }),

    diff: asyncHandler(async (req: Request, res: Response) => {
        const data = await FormRevisionService.diff(req.params.id, scopeOf(req));
        return handleSuccess({ res, data, type: "form" });
    }),

    open: asyncHandler(async (req: Request, res: Response) => {
        const dto = OpenFormRevisionDto.parse(req.body);
        const data = await FormRevisionService.open(req.params.id, scopeOf(req), req.user!.uid, dto);
        return handleSuccess({ res, message: "Revisão aberta", data, type: "form" });
    }),

    updateDraft: asyncHandler(async (req: Request, res: Response) => {
        const dto = UpdateFormRevisionDraftDto.parse(req.body);
        const data = await FormRevisionService.updateDraft(req.params.id, scopeOf(req), req.user!.uid, dto as never);
        return handleSuccess({ res, data, type: "form" });
    }),

    discard: asyncHandler(async (req: Request, res: Response) => {
        const data = await FormRevisionService.discard(req.params.id, scopeOf(req), req.user!.uid);
        return handleSuccess({ res, message: "Revisão descartada", data, type: "form" });
    }),

    publish: asyncHandler(async (req: Request, res: Response) => {
        const dto = PublishFormRevisionDto.parse(req.body);
        const data = await FormRevisionService.publish(req.params.id, scopeOf(req), req.user!.uid, dto);
        return handleSuccess({ res, message: "Revisão publicada", data, type: "form" });
    }),
};
