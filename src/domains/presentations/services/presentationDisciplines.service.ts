import { Types } from "mongoose";
import { BadRequestError, ConflictError, NotFoundError } from "@utils/errors";
import { DisciplineService } from "@domains/disciplines/services/discipline.service";
import { DisciplineRepository } from "@domains/disciplines/repositories/discipline.repository";
import type { CreateDisciplineInput, UpdateDisciplineInput } from "@domains/disciplines/dtos/discipline.dto";
import { loadPresentationForActor } from "../helpers/presentationAccess.helper";
import { countPresentationProjectsForSetPresentationDisciplineProjects, updatePresentationProjectsForDeletePresentationDiscipline, updatePresentationProjectsForSetPresentationDisciplineProjects, updatePresentationProjectsForSetPresentationDisciplineProjects2 } from "../repositories/presentationDisciplines.repository";

/** Mesma regra das outras edições: quem gerencia, até encerrar (disciplina é só organização, não trava ao iniciar). */
const loadEditable = async (uid: string, presentationId: string) => {
  const access = await loadPresentationForActor(uid, presentationId, "manage");
  if (access.doc.status === "finished") throw new ConflictError("Apresentação encerrada não pode ser editada.");
  return access;
};

/** Sem isso, quem gerencia a apresentação A editaria a disciplina de outro dono só sabendo o id. */
const assertBelongs = async (presentationId: string, disciplineId: string) => {
  const discipline = await DisciplineRepository.findById(disciplineId).catch(() => null);
  if (!discipline || discipline.isDeleted || discipline.presentationId !== presentationId) {
    throw new NotFoundError("Disciplina não encontrada nesta apresentação.");
  }
};

export const createPresentationDisciplinesService = async (
  uid: string,
  presentationId: string,
  items: CreateDisciplineInput[],
) => {
  const { isAdmin } = await loadEditable(uid, presentationId);
  return DisciplineService.createManyDisciplinesService(
    items.map((item) => ({ ...item, presentationId, eventId: null, createdBy: uid, isAdmin })),
  );
};

export const updatePresentationDisciplineService = async (
  uid: string,
  presentationId: string,
  disciplineId: string,
  dto: UpdateDisciplineInput,
) => {
  await loadEditable(uid, presentationId);
  await assertBelongs(presentationId, disciplineId);
  return DisciplineService.updateDisciplineService(disciplineId, dto, uid);
};

export const deletePresentationDisciplineService = async (uid: string, presentationId: string, disciplineId: string) => {
  await loadEditable(uid, presentationId);
  await assertBelongs(presentationId, disciplineId);
  const result = await DisciplineService.deleteDisciplineService(disciplineId, uid);
  await updatePresentationProjectsForDeletePresentationDiscipline(presentationId, disciplineId);
  return result;
};

/** Define quais projetos da apresentação têm a disciplina: os listados ganham, os demais perdem ([] = desvincular todos). */
export const setPresentationDisciplineProjectsService = async (
  uid: string,
  presentationId: string,
  disciplineId: string,
  projectIds: string[],
) => {
  await loadEditable(uid, presentationId);
  await assertBelongs(presentationId, disciplineId);

  const ids = [...new Set(projectIds)];
  if (ids.some((id) => !Types.ObjectId.isValid(id))) throw new BadRequestError("projectIds inválido.");
  const presentationOid = new Types.ObjectId(presentationId);
  const projectOids = ids.map((id) => new Types.ObjectId(id));
  const found = ids.length
    ? await countPresentationProjectsForSetPresentationDisciplineProjects(projectOids, presentationOid)
    : 0;
  if (found !== ids.length) throw new BadRequestError("Projeto não encontrado nesta apresentação.");

  const disciplineOid = new Types.ObjectId(disciplineId);
  await Promise.all([
    ids.length
      ? updatePresentationProjectsForSetPresentationDisciplineProjects(projectOids, presentationOid, disciplineOid)
      : null,
    updatePresentationProjectsForSetPresentationDisciplineProjects2(projectOids, presentationOid, disciplineOid),
  ]);
  return { disciplineId, projectIds: ids };
};
