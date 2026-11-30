import { claimReportLogo } from "@domains/reports/helpers/reportLogoAssets.helper";
import * as eventLifecycleRepo from "../repositories/eventLifecycle.repository";
import * as eventCoreRepo from "../repositories/eventCore.repository";
import * as eventMembersRepo from "../repositories/eventMembers.repository";
import * as userRepo from "../../users/repositories/user.repository";
import * as disciplineRepo from "../../disciplines/repositories/discipline.repository";
import { objectStorageService } from "@resources/storage/services/objectStorage.service";
import { Types } from "mongoose";
import { BadRequestError, ConflictError, NotFoundError } from "@utils/errors";
import { AcademicEvent } from "@app-types/features/event/event.types";
import { isEventFinished } from "@app-types/features/event/event.structure.types";
import { AcademicEventDocument } from "@domains/events/models/event.model.types";
import formatEntityId from "@utils/helpers/format/formatEntityId.helper";
import generateEventSlug from "@utils/helpers/generate/generateResourceSlug.helper";
import { CreateEventResponse } from "../dtos/eventCore.dto";
import { cancelJobsBestEffort, notifyEventLifecycleChange } from "./eventLifecycle.shared";

/**
 * Soft delete do evento via lifecycle plugin.
 * A permissao ja foi verificada pelo middleware requireOrganizer.
 */
export const deleteEvent = async (eventId: string, userId: string) => {
  if (!Types.ObjectId.isValid(eventId))
    throw new BadRequestError("ID inválido.");

  // Excluir um evento em andamento derrubaria avaliações em curso; e resultados já publicados sumiriam da área
  // pública — quem excluiu precisa antes encerrar o evento / despublicar os resultados (decisão explícita).
  const current = await eventCoreRepo.findEventById(eventId);
  if (current?.status === "in_progress") {
    throw new ConflictError(
      "Evento em andamento não pode ser excluído — encerre ou cancele o evento antes.",
      "EVENT_IN_PROGRESS",
    );
  }
  if (current && isEventFinished(current.status) && current.lifecycle?.resultsPublishedAt) {
    throw new ConflictError(
      "Os resultados deste evento estão publicados — despublique os resultados antes de excluir o evento.",
      "EVENT_RESULTS_PUBLISHED",
    );
  }

  const user = await userRepo.findUserByUid(userId);
  const deleted = await eventLifecycleRepo.softDeleteEvent(
    eventId,
    user?._id as Types.ObjectId | undefined,
  );
  if (!deleted) throw new NotFoundError("Evento não encontrado para remover.");
  await cancelJobsBestEffort(eventId, "deleteEvent");

  // Imagem não é deletada no soft delete — só quando o admin excluir de vez
  // via adminEventManagement (a implementar), junto com o hard delete.

  const mapped = formatEntityId(deleted, {
    removeV: true,
    dateToIso: true,
    deep: true,
  }) as AcademicEvent;

  notifyEventLifecycleChange(mapped, userId, "deleted").catch((err) => {
    console.error(
      "(deleteEvent) Falha ao registrar activity/emitir socket:",
      err,
    );
  });

  return deleted;
};

/**
 * Duplica a estrutura administrativa do evento (info básica, settings,
 * disciplinas) sem carregar dados de execução. Projetos,
 * formulários, membros, horários, avaliações e activity nunca são copiados.
 * Evento novo sempre nasce em "draft", sem period, só com o autor como
 * organizer/membro.
 */
/** Copia as configurações; a cópia é dona da própria referência da logo dos relatórios (sem ela, soltar a do original apagaria a logo da cópia). */
const copySettingsWithOwnLogo = async (source: any) => {
  const settings = JSON.parse(JSON.stringify(source ?? {}));
  const appearance = settings.reports?.appearance;
  if (!appearance?.logoImageId) return settings;
  try {
    settings.reports.appearance = await claimReportLogo(appearance);
  } catch (error) {
    console.warn("(duplicateEvent) Logo dos relatórios não copiada:", error);
    delete appearance.logoImageId;
    delete appearance.logoUrl;
  }
  return settings;
};

export const duplicateEvent = async (
  eventId: string,
  userId: string,
): Promise<CreateEventResponse> => {
  if (!Types.ObjectId.isValid(eventId))
    throw new BadRequestError("ID inválido.");

  const user = await userRepo.findUserByUid(userId);
  if (!user) throw new NotFoundError("Usuário não encontrado.");

  const source = await eventCoreRepo.findEventById(eventId);
  if (!source) throw new NotFoundError("Evento não encontrado.");
  const sourceAny = source as any;

  const newName = `${sourceAny.name} (cópia)`.slice(0, 120);
  const slug = generateEventSlug(newName);

  // Duplica o asset no storage — nunca reaproveita o mesmo imageId, senão
  // um soft-delete do evento original (que deleta a imagem) quebraria a cópia.
  let duplicatedImage: { url: string; imageId: string | null } | null = null;
  if (sourceAny.image?.imageId) {
    try {
      const copied = await objectStorageService.duplicateImage(
        sourceAny.image.imageId,
        "event",
      );
      duplicatedImage = { url: copied.url, imageId: copied.imageId };
    } catch (err) {
      console.warn(
        "(duplicateEvent) Falha ao duplicar imagem no storage:",
        err,
      );
    }
  }

  const toSave: Partial<AcademicEventDocument> & Record<string, unknown> = {
    name: newName,
    slug,
    shortDescription: sourceAny.shortDescription ?? null,
    description: sourceAny.description ?? null,
    // Período nunca é herdado — evita datas passadas/conflitantes.
    period: null,
    effectiveStartAt: null,
    effectiveEndAt: null,
    location: sourceAny.location ?? null,
    image: duplicatedImage,
    organizerIds: [user._id],
    memberIds: [user._id],
    disciplineIds: [],
    projectIds: [],
    settings: await copySettingsWithOwnLogo(sourceAny.settings),
    isPublished: false,
    isFeatured: false,
    status: "draft",
    createdBy: user._id,
  };

  let created;
  try {
    created = await eventCoreRepo.createEvent(toSave);
  } catch (err: any) {
    if (err?.code === 11000 || err?.code === 11001) {
      throw new ConflictError(
        "Já existe um evento com este identificador. Tente outro nome.",
      );
    }
    throw err;
  }

  await eventMembersRepo.createEventMembership(
    String(created._id),
    user._id as Types.ObjectId,
    "direct_add",
  );

  // Disciplinas são categorias reutilizáveis, não dados de execução — únicas
  // entidades relacionadas duplicadas de fato (não referenciar).
  const sourceDisciplines = await disciplineRepo.findDisciplines({
    eventId,
    limit: 1000,
  });
  if (sourceDisciplines.length > 0) {
    const newDisciplines = await Promise.all(
      sourceDisciplines.map((d: any) =>
        disciplineRepo.createDiscipline({
          name: d.name,
          description: d.description ?? "",
          image: d.image ?? null,
          eventId: String(created._id),
          createdBy: user._id as Types.ObjectId,
        }),
      ),
    );
    await eventCoreRepo.updateEvent(created._id, {
      disciplineIds: newDisciplines.map((d) => d._id) as any,
    } as any);
  }

  return {
    id: String(created._id),
    name: created.name,
    slug: created.slug!,
  };
};
