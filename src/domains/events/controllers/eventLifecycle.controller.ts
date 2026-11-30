import { Request, Response } from "express";
import { asyncHandler } from "@utils/handlers/async/asyncHandler";
import { handleSuccess } from "@utils/handlers/response/responseHandler";
import * as eventLifecycleService from "../services/eventLifecycle.service";
import { computeEventReadiness } from "../services/eventPublishReadiness.service";
import { EventTransitionService } from "../services/eventTransition.service";
import { getEventClosePreview } from "../services/eventClosePreview.service";
import { CancelEventDto, CompleteEventDto, ExtendEventDto } from "../dtos/eventLifecycle.dto";

export const eventLifecycleController = {
  // Arquiva o evento (reversível). req.event e permissao já verificados pelos middlewares.
  archiveEvent: asyncHandler(async (req: Request, res: Response) => {
    const eventId = req.event!.id;
    const updated = await eventLifecycleService.archiveEvent(eventId, req.user!.uid);
    return handleSuccess({
      res,
      message: "Evento arquivado",
      data: updated,
      type: "event",
    });
  }),

  // Desarquiva o evento. req.event e permissao já verificados pelos middlewares.
  unarchiveEvent: asyncHandler(async (req: Request, res: Response) => {
    const eventId = req.event!.id;
    const updated = await eventLifecycleService.unarchiveEvent(eventId, req.user!.uid);
    return handleSuccess({
      res,
      message: "Evento desarquivado",
      data: updated,
      type: "event",
    });
  }),

  // Publica o evento (RDN 3.5, Fase 6a). req.event e permissao já verificados pelos middlewares.
  publishEvent: asyncHandler(async (req: Request, res: Response) => {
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
  }),

  // Prontidão de publicação (blockers/warnings) — fonte única, o mesmo cálculo que o publish reexecuta.
  retrievePublishReadiness: asyncHandler(async (req: Request, res: Response) => {
    const readiness = await computeEventReadiness(req.event!.id);
    return handleSuccess({
      res,
      message: "Prontidão de publicação calculada",
      data: readiness,
      type: "event-publish-readiness",
    });
  }),

  // Despublica o evento (bloqueia com 409 EVENT_HAS_EVALUATIONS se já houver avaliação em andamento/concluída).
  unpublishEvent: asyncHandler(async (req: Request, res: Response) => {
    const eventId = req.event!.id;
    const updated = await eventLifecycleService.unpublishEvent(eventId, req.user!.uid);
    return handleSuccess({
      res,
      message: "Evento despublicado",
      data: updated,
      type: "event",
    });
  }),

  // Despublica ignorando a guarda de avaliações em andamento/concluídas — organizer/admin.
  emergencyUnpublishEvent: asyncHandler(async (req: Request, res: Response) => {
    const eventId = req.event!.id;
    const updated = await eventLifecycleService.emergencyUnpublishEvent(eventId, req.user!.uid);
    return handleSuccess({
      res,
      message: "Evento despublicado via override de emergência",
      data: updated,
      type: "event",
    });
  }),

  // Duplica a estrutura administrativa do evento (info + settings + disciplinas).
  duplicateEvent: asyncHandler(async (req: Request, res: Response) => {
    const eventId = req.event!.id;
    const created = await eventLifecycleService.duplicateEvent(eventId, req.user!.uid);
    return handleSuccess({
      res,
      status: 201,
      message: "Evento duplicado",
      data: created,
      type: "event",
    });
  }),

  // Estado operacional do ciclo de vida (horários reais, prorrogação, pendências e ações possíveis agora).
  retrieveLifecycle: asyncHandler(async (req: Request, res: Response) => {
    const info = await EventTransitionService.getEventLifecycleInfo(req.event!.id);
    return handleSuccess({
      res,
      message: "Ciclo de vida do evento",
      data: info,
      type: "event-lifecycle",
    });
  }),

  // Pré-visualização do encerramento (Fase 5): pendências, projetos sem nota, formulários a arquivar, relatórios
  // automáticos. Só informa — busca só quando o diálogo "Encerrar" abre.
  retrieveClosePreview: asyncHandler(async (req: Request, res: Response) => {
    const preview = await getEventClosePreview(req.event!.id);
    return handleSuccess({
      res,
      message: "Pré-visualização do encerramento",
      data: preview,
      type: "event-close-preview",
    });
  }),

  // Inicia o evento antes do horário previsto (`upcoming → in_progress`).
  startEvent: asyncHandler(async (req: Request, res: Response) => {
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
  }),

  // Encerra o evento (`in_progress → completed`). Com avaliações abertas responde 409
  // EVENT_HAS_PENDING_EVALUATIONS (resumo em `data`) até o cliente reenviar `acknowledgePending: true`.
  completeEvent: asyncHandler(async (req: Request, res: Response) => {
    const dto = CompleteEventDto.parse(req.body ?? {});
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
  }),

  // Libera os resultados do evento encerrado ao público/participantes (Fase 6). 409 com `code` explica o porquê
  // (não encerrado, não congelado, já publicado, sem nota).
  publishResults: asyncHandler(async (req: Request, res: Response) => {
    const event = await EventTransitionService.publishEventResults(req.event!.id, { actorUid: req.user!.uid });
    return handleSuccess({
      res,
      message: "Resultados publicados",
      data: event,
      type: "event",
    });
  }),

  // Retira os resultados do público (reversível).
  unpublishResults: asyncHandler(async (req: Request, res: Response) => {
    const event = await EventTransitionService.unpublishEventResults(req.event!.id, { actorUid: req.user!.uid });
    return handleSuccess({
      res,
      message: "Publicação dos resultados retirada",
      data: event,
      type: "event",
    });
  }),

  // Estende o fim do evento (só prorroga; não mexe em sessões).
  extendEvent: asyncHandler(async (req: Request, res: Response) => {
    const dto = ExtendEventDto.parse(req.body);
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
  }),

  // Cancela o evento (`draft|upcoming|in_progress → cancelled`), com motivo.
  cancelEvent: asyncHandler(async (req: Request, res: Response) => {
    const dto = CancelEventDto.parse(req.body);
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
  }),

  // POST /:id/reopen — retira o cancelamento: volta a rascunho descartando o que a execução criou.
  reopenEvent: asyncHandler(async (req: Request, res: Response) => {
    const updated = await EventTransitionService.reopenCancelledEvent(req.event!.id, { actorUid: req.user!.uid });
    return handleSuccess({
      res,
      message: "Cancelamento retirado",
      data: updated,
      type: "event",
    });
  }),

  // Soft delete do evento. req.event e permissao já verificados pelos middlewares.
  deleteEvent: asyncHandler(async (req: Request, res: Response) => {
    const eventId = req.event!.id;
    const userId = req.user!.uid;
    await eventLifecycleService.deleteEvent(eventId, userId);
    return handleSuccess({
      res,
      message: "Evento removido",
      data: null,
      type: "event",
    });
  }),
};
