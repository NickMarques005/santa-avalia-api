import * as eventLifecycleRepo from "../repositories/eventLifecycle.repository";
import * as userRepo from "../../users/repositories/user.repository";
import { Types } from "mongoose";
import { BadRequestError, ConflictError } from "@utils/errors";
import { AcademicEvent } from "@app-types/features/event/event.types";
import formatEntityId from "@utils/helpers/format/formatEntityId.helper";
import { syncEventLifecycleJobs } from "@resources/queues/workers/system/eventScheduleLifecycle/eventScheduleLifecycle.job";
import { cancelJobsBestEffort, notifyEventLifecycleChange } from "./eventLifecycle.shared";

/**
 * Arquiva o evento. Requer canEditEvent, já verificado
 * pelo middleware. Idempotente: 409 se já estava arquivado.
 */
export const archiveEvent = async (eventId: string, userId: string) => {
  if (!Types.ObjectId.isValid(eventId))
    throw new BadRequestError("ID inválido.");

  const user = await userRepo.findUserByUid(userId);
  const updated = await eventLifecycleRepo.archiveEvent(
    eventId,
    user?._id as Types.ObjectId | undefined,
  );
  if (!updated) throw new ConflictError("Evento já está arquivado.");

  // Evento arquivado não transiciona sozinho (o serviço de transição ignora arquivados); sem jobs soltos.
  await cancelJobsBestEffort(eventId, "archiveEvent");

  const mapped = formatEntityId(updated, {
    removeV: true,
    dateToIso: true,
    deep: true,
  }) as AcademicEvent;

  notifyEventLifecycleChange(mapped, userId, "archived").catch((err) => {
    console.error(
      "(archiveEvent) Falha ao registrar activity/emitir socket:",
      err,
    );
  });

  return mapped;
};

/**
 * Desarquiva o evento — ação não-destrutiva, sem confirmação pesada no
 * frontend. Idempotente: 409 se já não estava arquivado.
 */
export const unarchiveEvent = async (eventId: string, userId: string) => {
  if (!Types.ObjectId.isValid(eventId))
    throw new BadRequestError("ID inválido.");

  const updated = await eventLifecycleRepo.unarchiveEvent(eventId);
  if (!updated) throw new ConflictError("Evento não está arquivado.");

  // Volta a ser agendável: recria os jobs a partir do Mongo (se já passou do horário, o reconciliador/job
  // imediato executa a transição vencida). Best-effort — o reconciliador cura de qualquer forma.
  try {
    await syncEventLifecycleJobs(updated.toObject() as never);
  } catch (err) {
    console.error("(unarchiveEvent) Falha ao recriar jobs de ciclo de vida:", err);
  }

  const mapped = formatEntityId(updated, {
    removeV: true,
    dateToIso: true,
    deep: true,
  }) as AcademicEvent;

  notifyEventLifecycleChange(mapped, userId, "unarchived").catch((err) => {
    console.error(
      "(unarchiveEvent) Falha ao registrar activity/emitir socket:",
      err,
    );
  });

  return mapped;
};
