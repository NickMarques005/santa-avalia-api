import { IDiscipline } from "@domains/disciplines/models/discipline.model.types";
import { Discipline } from "@app-types/features/discipline/discipline.types";
import { DisciplineRepository } from "../repositories/discipline.repository";
import { NotFoundError, userSafeMessage } from "@utils/errors";
import { objectStorageService } from "@resources/storage/services/objectStorage.service";
import { TEMP_FOLDER } from "@app-types/storage/storagePaths.types";
import { Types } from "mongoose";
import { recordBulkActivity } from "@domains/activities/helpers/recordBulkActivity.helper";
import { buildBulkActivityMessage } from "@domains/activities/helpers/bulkActivityMessage.helper";
import { resolveUserObjectId } from "@utils/helpers/user/resolveUserObjectId.helper";
import { processAcademicResponsiblesForUpdate } from "@utils/helpers/academicResponsible/academicResponsibleImage.helper";
import { bold } from "@utils/helpers/format/inlineMarkup.helper";
import * as projectRepo from "@domains/projects/repositories/project.repository";
import { fmt, notifyDisciplineChange } from "./discipline.shared";
import { assertDisciplineBelongsToEvent, getDisciplineByIdService } from "./disciplineQueries.service";

export type DeleteManyDisciplinesResult = {
  deleted: string[];
  failed: { id: string; reason: string }[];
};

/** Atualiza disciplina */
export const updateDisciplineService = async (
  id: string,
  updates: Partial<
    Pick<
      IDiscipline,
      "name" | "description" | "image" | "academicResponsibles"
    >
  >,
  updatedBy?: string,
): Promise<Discipline> => {
  const current = await DisciplineRepository.findById(id);

  let newImage = updates.image;
  if (newImage?.imageId?.startsWith(`${TEMP_FOLDER}/`)) {
    const oldImageId = current?.image?.imageId ?? null;

    const moved = await objectStorageService.moveImageFromTemp(newImage.imageId, "discipline");
    newImage = { url: moved.newUrl, imageId: moved.newPublicId };
    updates = { ...updates, image: newImage };

    if (oldImageId && oldImageId !== moved.newPublicId) {
      try {
        await objectStorageService.deleteImage(oldImageId);
      } catch (err) {
        console.warn("(updateDisciplineService) Falha ao deletar imagem antiga do Cloudinary:", err);
      }
    }
  }

  if (updates.academicResponsibles) {
    updates = {
      ...updates,
      academicResponsibles: await processAcademicResponsiblesForUpdate(
        current?.academicResponsibles,
        updates.academicResponsibles,
      ),
    };
  }

  // Reavalia isTemplate: só faz sentido pra disciplinas que nasceram de um
  // template (têm templateSnapshot) — compara os valores pós-edição contra
  // o snapshot guardado na criação. Editar de volta pros valores originais
  // também volta a marcar como template (reavaliação simétrica, não é um
  // flag que só desliga).
  let isTemplateUpdate: { isTemplate?: boolean } = {};
  if (current?.templateSnapshot) {
    const snapshot = current.templateSnapshot;
    const mergedName = updates.name ?? current.name;
    const mergedDescription = updates.description ?? current.description ?? "";
    const mergedAvatarUrl =
      "image" in updates ? (updates.image?.url ?? null) : (current.image?.url ?? null);
    const mergedAcademicResponsibles =
      "academicResponsibles" in updates
        ? (updates.academicResponsibles ?? [])
        : (current.academicResponsibles ?? []);

    const stillMatchesTemplate =
      mergedName === (snapshot.name ?? "") &&
      mergedDescription === (snapshot.description ?? "") &&
      mergedAvatarUrl === (snapshot.avatarUrl ?? null) &&
      JSON.stringify(mergedAcademicResponsibles) === JSON.stringify(snapshot.academicResponsibles ?? []);

    isTemplateUpdate = { isTemplate: stillMatchesTemplate };
  }

  const updatedByOid = await resolveUserObjectId(updatedBy);
  const updated = await DisciplineRepository.updateById(id, {
    ...updates,
    ...isTemplateUpdate,
    updatedBy: updatedByOid,
  });
  if (!updated) throw new NotFoundError("Disciplina não encontrada.");
  const disciplineOut = fmt<Discipline>(updated);
  notifyDisciplineChange(
    disciplineOut,
    updatedBy,
    "discipline_updated",
    "discipline-updated",
    `Disciplina ${bold(disciplineOut.name)} foi atualizada.`,
  );
  return disciplineOut;
};

/**
 * Rompe o vínculo Project.disciplineIds -> disciplina ao excluí-la — sem
 * isso, projetos ficam apontando para uma disciplina que não existe mais
 * (mesmo padrão de FormAssignmentService.cascadeUnlink* usado em
 * project.service.ts/form.services.ts para o vínculo form<->projeto).
 */
const cascadeUnlinkDisciplineFromProjects = async (disciplineId: string): Promise<void> => {
  await projectRepo.pullDisciplineFromProjects(disciplineId);
};

/** Remove (soft-delete por padrão, hard se flag) */
export const deleteDisciplineService = async (
  id: string,
  deletedBy?: string,
  hard = false,
  opts?: { skipActivity?: boolean },
): Promise<Discipline | null> => {
  if (hard) {
    const deleted = await DisciplineRepository.hardDeleteById(id);
    if (!deleted) return null;
    await cascadeUnlinkDisciplineFromProjects(id);
    const disciplineOut = fmt<Discipline>(deleted);
    notifyDisciplineChange(
      disciplineOut,
      deletedBy,
      "discipline_deleted",
      "discipline-deleted",
      `Disciplina ${bold(disciplineOut.name)} foi removida.`,
      opts,
    );
    return disciplineOut;
  }
  const deletedByOid = await resolveUserObjectId(deletedBy);
  const deleted = await DisciplineRepository.softDeleteById(id, deletedByOid);
  if (!deleted) throw new NotFoundError("Disciplina não encontrada.");

  // Mesmo em soft delete, o vínculo precisa ser rompido de verdade (não só
  // "escondido") — se a disciplina for restaurada depois, o vínculo tem que
  // ser refeito manualmente, não ressurgir sozinho nos projetos.
  await cascadeUnlinkDisciplineFromProjects(id);

  const disciplineOut = fmt<Discipline>(deleted);
  notifyDisciplineChange(
    disciplineOut,
    deletedBy,
    "discipline_deleted",
    "discipline-deleted",
    `Disciplina ${bold(disciplineOut.name)} foi removida.`,
    opts,
  );
  return disciplineOut;
};

/**
 * Bulk-delete — loop sequencial não
 * transacional, mesmo padrão de createManyDisciplinesService: item com erro
 * não aborta o lote, entra em `failed` e os demais continuam. Cada id passa
 * por assertDisciplineBelongsToEvent — sem isso alguém com permissão no
 * evento A poderia apagar uma disciplina do evento B só sabendo o id.
 *
 * Activity: cada item ainda emite seu socket individual (pra listas em tempo
 * real reagirem item a item), mas SKIPA a EventActivity individual
 * (`skipActivity`) — no fim do lote, 1 única linha resume tudo ("Foram
 * removidas N disciplinas do evento."), nunca 1 linha por item.
 */
export const deleteManyDisciplinesService = async (
  ids: string[],
  eventId: string,
  deletedBy?: string,
): Promise<DeleteManyDisciplinesResult> => {
  const deleted: string[] = [];
  const failed: { id: string; reason: string }[] = [];

  for (const id of ids) {
    try {
      await assertDisciplineBelongsToEvent(id, eventId);
      await deleteDisciplineService(id, deletedBy, false, { skipActivity: true });
      deleted.push(id);
    } catch (err: any) {
      failed.push({ id, reason: userSafeMessage(err, "Erro ao remover disciplina") });
    }
  }

  if (deleted.length > 0) {
    await recordBulkActivity(
      eventId,
      deletedBy,
      "discipline-deleted",
      "discipline",
      buildBulkActivityMessage(deleted.length, "disciplina", "disciplinas", "removida", "removidas"),
    );
  }

  return { deleted, failed };
};

export interface UnlinkDisciplineProjectsResult {
  unlinkedCount: number;
  unlinkedProjectIds: string[];
}

/**
 * Desvincula a disciplina de N projetos em lote — 1
 * `updateMany` no lugar de N `findByIdAndUpdate`. `projectIds` omitido/vazio
 * = resolve sozinho todos os projetos do evento que hoje têm essa
 * disciplina vinculada.
 */
export const unlinkDisciplineFromProjectsService = async (
  disciplineId: string,
  eventId: string,
  projectIds: string[] | undefined,
  updatedBy?: string,
): Promise<UnlinkDisciplineProjectsResult> => {
  const filter: Record<string, unknown> = {
    eventId,
    disciplineIds: disciplineId,
    isDeleted: false,
  };
  if (projectIds && projectIds.length > 0) {
    filter._id = { $in: projectIds.filter((pid) => Types.ObjectId.isValid(pid)) };
  }

  const affected = await projectRepo.findProjectIdsMatching(filter);
  const affectedIds = affected.map((p) => String(p._id));
  if (affectedIds.length === 0) {
    return { unlinkedCount: 0, unlinkedProjectIds: [] };
  }

  await projectRepo.pullDisciplineFromProjects(disciplineId, affectedIds);

  const discipline = await getDisciplineByIdService(disciplineId);
  notifyDisciplineChange(
    discipline,
    updatedBy,
    "discipline_updated",
    "discipline-updated",
    `Disciplina ${bold(discipline.name)} foi desvinculada de ${affectedIds.length} projeto(s).`,
  );

  return { unlinkedCount: affectedIds.length, unlinkedProjectIds: affectedIds };
};
