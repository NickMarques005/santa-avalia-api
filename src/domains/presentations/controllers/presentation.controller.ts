import { Request, Response } from "express";
import { asyncHandler } from "@utils/handlers/async/asyncHandler";
import { handleSuccess, handleError } from "@utils/handlers/response/responseHandler";
import { parsePageLimit } from "@utils/helpers/parse/query/parsePagination.helper";
import * as presentationService from "../services/presentation.service";
import {
  AddParticipantDto,
  CreatePresentationDto,
  UpdatePresentationDto,
} from "../dtos/presentation.dto";

export const presentationController = {
  createPresentation: asyncHandler(async (req: Request, res: Response) => {
    try {
      const uid = req.user!.uid;
      const dto = CreatePresentationDto.parse(req.body);
      const created = await presentationService.createPresentationService(uid, dto);
      return handleSuccess({ res, status: 201, message: "Apresentação criada.", data: created, type: "presentation" });
    } catch (error: any) {
      return handleError({ res, status: error.statusCode || 500, error: error.message });
    }
  }),

  getPresentation: asyncHandler(async (req: Request, res: Response) => {
    try {
      const uid = req.user!.uid;
      const { id } = req.params;
      const presentation = await presentationService.getPresentationByIdService(uid, id);
      return handleSuccess({ res, data: presentation, type: "presentation" });
    } catch (error: any) {
      return handleError({ res, status: error.statusCode || 500, error: error.message });
    }
  }),

  listMyPresentations: asyncHandler(async (req: Request, res: Response) => {
    try {
      const uid = req.user!.uid;
      const { page, limit } = parsePageLimit(req);
      const status = req.query.status as string | undefined;
      const result = await presentationService.listPresentationsService({ uid, status, page, limit });
      const { items, ...meta } = result;
      return handleSuccess({ res, data: items, meta, type: "presentation" });
    } catch (error: any) {
      return handleError({ res, status: error.statusCode || 500, error: error.message });
    }
  }),

  listAllPresentations: asyncHandler(async (req: Request, res: Response) => {
    try {
      const { page, limit } = parsePageLimit(req);
      const status = req.query.status as string | undefined;
      const result = await presentationService.listAllPresentationsService({ status, page, limit });
      const { items, ...meta } = result;
      return handleSuccess({ res, data: items, meta, type: "presentation" });
    } catch (error: any) {
      return handleError({ res, status: error.statusCode || 500, error: error.message });
    }
  }),

  updatePresentation: asyncHandler(async (req: Request, res: Response) => {
    try {
      const uid = req.user!.uid;
      const { id } = req.params;
      const dto = UpdatePresentationDto.parse(req.body);
      const updated = await presentationService.updatePresentationService(uid, id, dto);
      return handleSuccess({ res, message: "Apresentação atualizada.", data: updated, type: "presentation" });
    } catch (error: any) {
      return handleError({ res, status: error.statusCode || 500, error: error.message });
    }
  }),

  startPresentation: asyncHandler(async (req: Request, res: Response) => {
    try {
      const uid = req.user!.uid;
      const { id } = req.params;
      const updated = await presentationService.startPresentationService(uid, id);
      return handleSuccess({ res, message: "Apresentação iniciada.", data: updated, type: "presentation" });
    } catch (error: any) {
      return handleError({ res, status: error.statusCode || 500, error: error.message });
    }
  }),

  finishPresentation: asyncHandler(async (req: Request, res: Response) => {
    try {
      const uid = req.user!.uid;
      const { id } = req.params;
      const updated = await presentationService.finishPresentationService(uid, id);
      return handleSuccess({ res, message: "Apresentação encerrada.", data: updated, type: "presentation" });
    } catch (error: any) {
      return handleError({ res, status: error.statusCode || 500, error: error.message });
    }
  }),

  deletePresentation: asyncHandler(async (req: Request, res: Response) => {
    try {
      const uid = req.user!.uid;
      const { id } = req.params;
      await presentationService.deletePresentationService(uid, id);
      return handleSuccess({ res, message: "Apresentação removida.", type: "presentation" });
    } catch (error: any) {
      return handleError({ res, status: error.statusCode || 500, error: error.message });
    }
  }),

  addParticipant: asyncHandler(async (req: Request, res: Response) => {
    try {
      const uid = req.user!.uid;
      const { id } = req.params;
      const dto = AddParticipantDto.parse(req.body);
      const updated = await presentationService.addParticipantService(uid, id, dto.userId);
      return handleSuccess({ res, status: 201, message: "Participante adicionado.", data: updated, type: "presentation" });
    } catch (error: any) {
      return handleError({ res, status: error.statusCode || 500, error: error.message });
    }
  }),

  removeParticipant: asyncHandler(async (req: Request, res: Response) => {
    try {
      const uid = req.user!.uid;
      const { id, userId } = req.params;
      const updated = await presentationService.removeParticipantService(uid, id, userId);
      return handleSuccess({ res, message: "Participante removido.", data: updated, type: "presentation" });
    } catch (error: any) {
      return handleError({ res, status: error.statusCode || 500, error: error.message });
    }
  }),
};
