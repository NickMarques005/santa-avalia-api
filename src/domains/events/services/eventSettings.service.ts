import { swapReportLogo } from "@domains/reports/helpers/reportLogoAssets.helper";
import * as eventCoreRepo from "../repositories/eventCore.repository";
import * as userRepo from "../../users/repositories/user.repository";
import { Types } from "mongoose";
import { BadRequestError, ConflictError, NotFoundError } from "@utils/errors";
import { AcademicEvent } from "@app-types/features/event/event.types";
import formatEntityId from "@utils/helpers/format/formatEntityId.helpers";
import { EVENT_ROLE_PERMISSIONS } from "@app-types/features/event/event.permissions.types";
import { expandPermissionPreset } from "../helpers/defaultEventPermissions";
import { UpdateEventSettingsInput } from "../dtos/eventSettings.dto";
import { effectiveEvaluationValue, findFrozenSettingsChanges } from "../helpers/eventSettingsFreeze.helper";
import { isEventClosedStatus } from "@domains/projects/helpers/projectStatus.helper";
import { recordEventActivity } from "@domains/activities/services/eventActivity.service";
import { buildActivityActor } from "@domains/activities/helpers/buildActivityActor.helper";
import { getSocketIO } from "@resources/socket";
import { emitToRoom } from "@resources/socket/utils/emit";
import { EventSettingsUpdatedSocketPayload } from "@app-types/features/event/event.socket.types";
import { bold } from "@utils/helpers/format/inlineMarkup.helper";
import { recomputeEventResults } from "@domains/evaluations/services/consolidation.service";

function deepMerge(
  target: Record<string, any>,
  source: Record<string, any>,
): Record<string, any> {
  const result = { ...target };
  for (const key of Object.keys(source)) {
    const sv = source[key];
    const tv = target[key];
    if (
      sv !== null &&
      typeof sv === "object" &&
      !Array.isArray(sv) &&
      typeof tv === "object" &&
      tv !== null &&
      !Array.isArray(tv)
    ) {
      result[key] = deepMerge(tv, sv);
    } else {
      result[key] = sv;
    }
  }
  return result;
}

/**
 * Atualiza as configuracoes do evento com deep merge.
 * A permissao ja foi verificada pelo middleware requireEventPermission('canManageSettings').
 */
export const updateEventSettings = async (
  eventId: string,
  dto: UpdateEventSettingsInput,
  userId: string,
) => {
  if (!Types.ObjectId.isValid(eventId))
    throw new BadRequestError("ID inválido.");

  const event = await eventCoreRepo.findEventById(eventId);
  if (!event) throw new NotFoundError("Evento não encontrado.");

  // Evento terminado: congela o que vale só durante o evento e o que define a nota (ver o helper). Fica antes das
  // travas de publicação porque a mensagem certa aqui não é "despublique" — um evento terminado não despublica.
  if (isEventClosedStatus((event as any).status)) {
    const frozen = findFrozenSettingsChanges((event as any).settings, dto);
    if (frozen.length > 0) {
      throw new ConflictError(
        `O evento foi ${(event as any).status === "cancelled" ? "cancelado" : "encerrado"} — estas configurações não podem mais ser alteradas: ${frozen.join(", ")}.`,
        "EVENT_CLOSED",
        { frozen },
      );
    }
  }

  // RDN Sessões do Evento §7 — sessionMode trava junto com isPublished
  // (mesma regra do período). Só esse campo é travado, o resto de
  // `evaluation` continua livre mesmo publicado.
  if (dto.evaluation?.sessionMode !== undefined && (event as any).isPublished === true) {
    throw new ConflictError(
      "sessionMode não pode ser alterado após a publicação do evento — despublique primeiro.",
    );
  }

  // Fase 1.D — o método de consolidação e o limite de outlier definem COMO a nota final é calculada:
  // mudar depois de publicado (com avaliações a caminho) alteraria o resultado de quem já foi avaliado.
  // Só bloqueia quando o valor realmente muda (reenviar o mesmo valor é inofensivo).
  if ((event as any).isPublished === true) {
    const currentEvaluation = ((event as any).settings?.evaluation ?? {}) as {
      consolidationMethod?: string;
      outlierThresholdPoints?: number | null;
    };
    // Valor efetivo (ausente/null = média simples / outlier desligado): reenviar o padrão não é mudança.
    const changesConsolidation =
      (dto.evaluation?.consolidationMethod !== undefined &&
        effectiveEvaluationValue("consolidationMethod", dto.evaluation.consolidationMethod) !==
          effectiveEvaluationValue("consolidationMethod", currentEvaluation.consolidationMethod)) ||
      (dto.evaluation?.outlierThresholdPoints !== undefined &&
        effectiveEvaluationValue("outlierThresholdPoints", dto.evaluation.outlierThresholdPoints) !==
          effectiveEvaluationValue("outlierThresholdPoints", currentEvaluation.outlierThresholdPoints));
    if (changesConsolidation) {
      throw new ConflictError(
        "O método de consolidação e o limite de outlier não podem ser alterados após a publicação do evento — despublique primeiro.",
      );
    }
  }

  const currentSettings = (event as any).settings ?? {};
  // Ausente (evento criado antes desta feature) é tratado como "custom" —
  // preserva o comportamento anterior (roles sempre editável à mão).
  const currentPreset = currentSettings.permissionPreset ?? "custom";

  let dtoToApply: UpdateEventSettingsInput = dto;
  // Quando true, `roles` precisa SUBSTITUIR currentSettings.roles inteiro no
  // merge final, não ser mesclado com ele — ver comentário acima de
  // `mergedSettings` mais abaixo pra o motivo.
  let rolesFromPreset = false;

  if (dto.permissionPreset && dto.permissionPreset !== "custom") {
    // Preset != "custom" sempre manda: roles é derivado no servidor a partir
    // do preset, ignorando qualquer `roles` que tenha vindo junto no mesmo
    // payload (preset > roles na edição — diferente da criação, onde
    // roles > preset; aqui o preset é uma trava, não um atalho).
    dtoToApply = { ...dto, roles: expandPermissionPreset(dto.permissionPreset) };
    rolesFromPreset = true;
  } else if (!dto.permissionPreset && dto.roles && currentPreset !== "custom") {
    // Evento travado (preset salvo != "custom") e o payload tenta editar
    // roles sem antes destravar.
    throw new BadRequestError(
      'Altere o preset de permissões para "Personalizado" antes de editar as permissões manualmente.',
    );
  }

  // Valida que todas as permission keys no campo roles sao validas
  if (dtoToApply.roles) {
    for (const perms of Object.values(dtoToApply.roles)) {
      for (const key of Object.keys(perms ?? {})) {
        if (!EVENT_ROLE_PERMISSIONS.includes(key as any)) {
          throw new BadRequestError(`Chave de permissão inválida: ${key}`);
        }
      }
    }
  }

  // Logo dos relatórios: asset com contagem de referências (o evento é um dos donos). `logoImageId` null limpa; ausente não mexe.
  const incomingAppearance = dtoToApply.reports?.appearance;
  if (incomingAppearance && "logoImageId" in incomingAppearance) {
    const appearance = await swapReportLogo(currentSettings.reports?.appearance, incomingAppearance);
    dtoToApply = { ...dtoToApply, reports: { ...dtoToApply.reports, appearance } as typeof dtoToApply.reports };
  }

  const mergedSettings = deepMerge(currentSettings, dtoToApply);
  if (rolesFromPreset) {
    // deepMerge é recursivo: se deixado mesclar currentSettings.roles com o
    // roles novo, ele mescla CADA CARGO e CADA PERMISSÃO individualmente —
    // uma chave que o preset novo não menciona (ex: canInviteGuests que só
    // existia no preset anterior) sobrevive do estado antigo em vez de
    // sumir. Preset é uma foto nova e completa, não um patch incremental:
    // substitui `roles` inteiro pelo resultado de expandPermissionPreset,
    // sem herdar nada do que estava salvo antes.
    mergedSettings.roles = dtoToApply.roles;
  }

  const updated = await eventCoreRepo.updateEvent(eventId, {
    settings: mergedSettings,
  } as any);
  if (!updated)
    throw new NotFoundError("Evento não encontrado para atualizar.");

  // Escala do resultado: só exibição, livre a qualquer momento — os resultados gravados passam para a escala nova.
  const previousScale = currentSettings.evaluation?.resultMaxScore ?? null;
  if (dto.evaluation?.resultMaxScore !== undefined && (dto.evaluation.resultMaxScore ?? null) !== previousScale) {
    await recomputeEventResults(eventId);
  }

  const mapped = formatEntityId(updated, {
    removeV: true,
    dateToIso: true,
    deep: true,
  }) as AcademicEvent;

  // EventActivity + emit socket (kind: "settings") — best-effort, nunca
  // bloqueia a resposta HTTP (que já é a confirmação para o autor da ação).
  // dtoToApply (não dto) pra "roles" entrar em changedGroups mesmo quando foi
  // derivado do preset e não veio explícito no payload original do client.
  const changedGroups = Object.keys(dtoToApply);
  notifyEventSettingsUpdated(mapped, userId, changedGroups).catch((err) => {
    console.error(
      "(updateEventSettings) Falha ao registrar activity/emitir socket:",
      err,
    );
  });

  return mapped;
};

/**
 * Registra a EventActivity e emite `kind: "settings"` na room do evento.
 * `groups` discrimina quais grupos de EventSettings mudaram nesse update,
 * pra invalidação seletiva de cache nos demais membros conectados.
 */
const notifyEventSettingsUpdated = async (
  event: AcademicEvent,
  userId: string,
  groups: string[],
) => {
  const actingUser = await userRepo.findUserByUid(userId);
  const actor = actingUser ? buildActivityActor(actingUser) : undefined;
  const groupsLabel = groups.join(", ") || "configurações";

  await recordEventActivity({
    eventId: event.id,
    kind: "event-settings-updated",
    scope: "event-settings",
    message: actor
      ? `${bold(actor.name)} atualizou as configurações (${groupsLabel}) do evento ${bold(event.name)}.`
      : `As configurações (${groupsLabel}) do evento ${bold(event.name)} foram atualizadas.`,
    entity: {
      type: "event-settings",
      label: event.name,
      avatarUrl: event.image?.url ?? null,
    },
    actor,
  });

  const payload: EventSettingsUpdatedSocketPayload = {
    kind: "settings",
    eventId: event.id,
    updatedAt: event.updatedAt ?? new Date().toISOString(),
    updatedById: actor?.id ?? userId,
    groups,
    event,
  };
  emitToRoom(getSocketIO(), `event:${event.id}`, "event:update", payload);
};
