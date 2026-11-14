import { Types } from "mongoose";
import { ProjectModel } from "@domains/projects/models/project.model";
import { DisciplineModel } from "@domains/discipline/models/discipline.model";
import { FormModel } from "@domains/forms/models/form.model";

/**
 * Leituras enxutas do live (nome/imagem/disciplinas/título) — só o que os cartões mostram, em lote.
 * Só entram projetos que de fato participam do evento em andamento: publicados e não apagados/arquivados
 * (as avaliações só existem para eles; ver `evaluation.service` / PROGRESS_14).
 */
export const findLiveProjectCards = (eventId: string) =>
  ProjectModel.find({
    eventId: new Types.ObjectId(eventId),
    isPublished: true,
    isDeleted: { $ne: true },
    isArchived: { $ne: true },
  })
    .select("name description image.url disciplineIds groupMembers.id groupMembers.name groupMembers.avatar groupMembers.isLeader")
    .lean()
    .exec();

/**
 * Projetos do live com o que a aba "Projetos" mostra (descrição e integrantes além do cartão). E-mail e RA dos
 * integrantes ficam de fora da projeção — o live não os usa nem os expõe. Mesmo recorte de `findLiveProjectCards`.
 */
export const findLiveProjects = (eventId: string) =>
  ProjectModel.find({
    eventId: new Types.ObjectId(eventId),
    isPublished: true,
    isDeleted: { $ne: true },
    isArchived: { $ne: true },
  })
    .select("name description image.url disciplineIds groupMembers.id groupMembers.name groupMembers.avatar groupMembers.isLeader")
    .lean()
    .exec();

export const findLiveDisciplineCards = (ids: Array<string | Types.ObjectId>) =>
  ids.length ? DisciplineModel.find({ _id: { $in: ids } }).select("name description image.url").lean().exec() : Promise.resolve([]);

export const findLiveFormTitles = (ids: Array<string | Types.ObjectId>) =>
  ids.length ? FormModel.find({ _id: { $in: ids } }).select("title").lean().exec() : Promise.resolve([]);

/** Escala de nota dos formulários (para `resolveMaxScore`). */
export const findLiveFormScales = (ids: Array<string | Types.ObjectId>) =>
  ids.length
    ? FormModel.find({ _id: { $in: ids } }).select("settings.evaluation.maxScore settings.evaluation.scoringMode settings.evaluation.requireManualFinalGrade scoring.maxScore").lean().exec()
    : Promise.resolve([]);

export const EventLiveRepository = {
  findProjectCards: findLiveProjectCards,
  findProjects: findLiveProjects,
  findDisciplineCards: findLiveDisciplineCards,
  findFormTitles: findLiveFormTitles,
  findFormScales: findLiveFormScales,
};
