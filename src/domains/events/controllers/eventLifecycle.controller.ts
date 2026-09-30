import { Request, Response } from "express";
import { asyncHandler } from "@utils/handlers/async/asyncHandler";
import {
  handleSuccess,
  handleError,
} from "@utils/handlers/response/responseHandler";
import * as eventLifecycleService from "../services/eventLifecycle.service";
import { computeEventReadiness } from "../services/eventPublishReadiness.service";
import { EventTransitionService } from "../services/eventTransition.service";
import { CancelEventDto, CompleteEventDto, ExtendEventDto } from "../dtos/eventLifecycle.dto";

export const eventLifecycleController = {
  // Arquiva o evento (reversível). req.event e permissao já verificados pelos middlewares.
  archiveEvent: asyncHandler(async (req: Request, res: Response) => {
    try {
      const eventId = req.event!.id;
      const updated = await eventLifecycleService.archiveEvent(eventId, req.user!.uid);
      return handleSuccess({
        res,
        message: "Evento arquivado",
        data: updated,
        type: "event",
      });
    } catch (error: any) {
      return handleError({
        res,
        status: error.statusCode || 500,
        error: error.message || "Erro ao arquivar evento",
      });
    }
  }),

  // Desarquiva o evento. req.event e permissao já verificados pelos middlewares.
  unarchiveEvent: asyncHandler(async (req: Request, res: Response) => {
    try {
      const eventId = req.event!.id;
      const updated = await eventLifecycleService.unarchiveEvent(eventId, req.user!.uid);
      return handleSuccess({
        res,
        message: "Evento desarquivado",
        data: updated,
        type: "event",
      });
    } catch (error: any) {
      return handleError({
        res,
        status: error.statusCode || 500,
        error: error.message || "Erro ao desarquivar evento",
      });
    }
  }),

  // Publica o evento (RDN 3.5, Fase 6a). req.event e permissao já verificados pelos middlewares.
  publishEvent: asyncHandler(async (req: Request, res: Response) => {
    try {
      const eventId = req.event!.id;
      const { event, schedule, warnings } = await eventLifecycleService.publishEvent(
        eventId,
        req.user!.uid,
      );
      // `data` continua sendo o evento (mesmo envelope de archive/unarchive); a agenda e os avisos
      // não bloqueantes vão em `meta`.
      return handleSuccess({
        res,
        message: "Evento publicado",
        data: event,
        type: "event",
        meta: { schedule, warnings },
      });
    } catch (error: any) {
      // 422 EVENT_NOT_READY carrega a lista de pendências em `details` → `data` (o front abre o diálogo).
      return handleError({
        res,
        status: error.statusCode || 500,
        error: error.message || "Erro ao publicar evento",
        code: error.code,
        data: error.details,
      });
    }
  }),

  // Prontidão de publicação (blockers/warnings) — fonte única, o mesmo cálculo que o publish reexecuta.
  retrievePublishReadiness: asyncHandler(async (req: Request, res: Response) => {
    try {
      const readiness = await computeEventReadiness(req.event!.id);
      return handleSuccess({
        res,
        message: "Prontidão de publicação calculada",
        data: readiness,
        type: "event-publish-readiness",
      });
    } catch (error: any) {
      return handleError({
        res,
        status: error.statusCode || 500,
        error: error.message || "Erro ao calcular a prontidão do evento",
      });
    }
  }),

  // Despublica o evento (bloqueia com 409 EVENT_HAS_EVALUATIONS se já houver avaliação em andamento/concluída).
  unpublishEvent: asyncHandler(async (req: Request, res: Response) => {
    try {
      const eventId = req.event!.id;
      const updated = await eventLifecycleService.unpublishEvent(eventId, req.user!.uid);
      return handleSuccess({
        res,
        message: "Evento despublicado",
        data: updated,
        type: "event",
      });
    } catch (error: any) {
      return handleError({
        res,
        status: error.statusCode || 500,
        error: error.message || "Erro ao despublicar evento",
        code: error.code,
        data: error.details,
      });
    }
  }),

  // Despublica ignorando a guarda de avaliações em andamento/concluídas — organizer/admin.
  emergencyUnpublishEvent: asyncHandler(async (req: Request, res: Response) => {
    try {
      const eventId = req.event!.id;
      const updated = await eventLifecycleService.emergencyUnpublishEvent(eventId, req.user!.uid);
      return handleSuccess({
        res,
        message: "Evento despublicado via override de emergência",
        data: updated,
        type: "event",
      });
    } catch (error: any) {
      return handleError({
        res,
        status: error.statusCode || 500,
        error: error.message || "Erro ao despublicar evento",
        code: error.code,
        data: error.details,
      });
    }
  }),

  // Duplica a estrutura administrativa do evento (info + settings + disciplinas).
  duplicateEvent: asyncHandler(async (req: Request, res: Response) => {
    try {
      const eventId = req.event!.id;
      const created = await eventLifecycleService.duplicateEvent(eventId, req.user!.uid);
      return handleSuccess({
        res,
        status: 201,
        message: "Evento duplicado",
        data: created,
        type: "event",
      });
    } catch (error: any) {
      return handleError({
        res,
        status: error.statusCode || 500,
        error: error.message || "Erro ao duplicar evento",
      });
    }
  }),

  // Estado operacional do ciclo de vida (horários reais, prorrogação, pendências e ações possíveis agora).
  retrieveLifecycle: asyncHandler(async (req: Request, res: Response) => {
    try {
      const info = await EventTransitionService.getEventLifecycleInfo(req.event!.id);
      return handleSuccess({
        res,
        message: "Ciclo de vida do evento",
        data: info,
        type: "event-lifecycle",
      });
    } catch (error: any) {
      return handleError({
        res,
        status: error.statusCode || 500,
        error: error.message || "Erro ao consultar o ciclo de vida do evento",
      });
    }
  }),

  // Inicia o evento antes do horário previsto (`upcoming → in_progress`).
  startEvent: asyncHandler(async (req: Request, res: Response) => {
    try {
      const result = await EventTransitionService.startEvent(req.event!.id, {
        reason: "manual",
        actorUid: req.user!.uid,
      });
      return handleSuccess({
        res,
        message: "Evento iniciado",
        data: result.event,
        type: "event",
      });
    } catch (error: any) {
      return handleError({
        res,
        status: error.statusCode || 500,
        error: error.message || "Erro ao iniciar evento",
        code: error.code,
        data: error.details,
      });
    }
  }),

  // Encerra o evento (`in_progress → completed`). Com avaliações abertas responde 409
  // EVENT_HAS_PENDING_EVALUATIONS (resumo em `data`) até o cliente reenviar `acknowledgePending: true`.
  completeEvent: asyncHandler(async (req: Request, res: Response) => {
    const dto = CompleteEventDto.parse(req.body ?? {});
    try {
      const result = await EventTransitionService.completeEvent(req.event!.id, {
        reason: "manual",
        actorUid: req.user!.uid,
        acknowledgePending: dto.acknowledgePending,
      });
      return handleSuccess({
        res,
        message: "Evento encerrado",
        data: result.event,
        type: "event",
      });
    } catch (error: any) {
      return handleError({
        res,
        status: error.statusCode || 500,
        error: error.message || "Erro ao encerrar evento",
        code: error.code,
        data: error.details,
      });
    }
  }),

  // Estende o fim do evento (só prorroga; não mexe em sessões).
  extendEvent: asyncHandler(async (req: Request, res: Response) => {
    const dto = ExtendEventDto.parse(req.body);
    try {
      const updated = await EventTransitionService.extendEvent(req.event!.id, {
        actorUid: req.user!.uid,
        newEndAt: new Date(dto.newEndAt),
        reason: dto.reason,
      });
      return handleSuccess({
        res,
        message: "Prazo do evento estendido",
        data: updated,
        type: "event",
      });
    } catch (error: any) {
      return handleError({
        res,
        status: error.statusCode || 500,
        error: error.message || "Erro ao estender evento",
        code: error.code,
        data: error.details,
      });
    }
  }),

  // Cancela o evento (`draft|upcoming|in_progress → cancelled`), com motivo.
  cancelEvent: asyncHandler(async (req: Request, res: Response) => {
    const dto = CancelEventDto.parse(req.body);
    try {
      const updated = await EventTransitionService.cancelEvent(req.event!.id, {
        actorUid: req.user!.uid,
        reason: dto.reason,
      });
      return handleSuccess({
        res,
        message: "Evento cancelado",
        data: updated,
        type: "event",
      });
    } catch (error: any) {
      return handleError({
        res,
        status: error.statusCode || 500,
        error: error.message || "Erro ao cancelar evento",
        code: error.code,
        data: error.details,
      });
    }
  }),

  // Soft delete do evento. req.event e permissao já verificados pelos middlewares.
  deleteEvent: asyncHandler(async (req: Request, res: Response) => {
    try {
      const eventId = req.event!.id;
      const userId = req.user!.uid;
      await eventLifecycleService.deleteEvent(eventId, userId);
      return handleSuccess({
        res,
        message: "Evento removido",
        data: null,
        type: "event",
      });
    } catch (error: any) {
      return handleError({
        res,
        status: error.statusCode || 500,
        error: error.message || "Erro ao remover evento",
      });
    }
  }),
};
