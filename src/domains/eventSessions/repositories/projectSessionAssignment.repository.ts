import { Types } from "mongoose";
import ProjectSessionAssignmentModel from "../models/projectSessionAssignment.model";

/**
 * Designa (ou realoca) um FormAssignment a uma EventSession — atômico por
 * `formAssignmentId` (índice único garante no máximo 1 designação ativa por
 * FormAssignment, RDN Sessões do Evento seção 3).
 */
export const upsertAssignment = (formAssignmentId: string, eventSessionId: string, eventId: string) =>
  ProjectSessionAssignmentModel.findOneAndUpdate(
    { formAssignmentId: new Types.ObjectId(formAssignmentId) },
    {
      $set: {
        eventSessionId: new Types.ObjectId(eventSessionId),
        eventId: new Types.ObjectId(eventId),
      },
    },
    { upsert: true, new: true },
  );

export const findAssignmentByFormAssignmentId = (formAssignmentId: string) =>
  ProjectSessionAssignmentModel.findOne({ formAssignmentId: new Types.ObjectId(formAssignmentId) });

export const findAssignmentsByFormAssignmentIds = (formAssignmentIds: string[]) =>
  formAssignmentIds.length
    ? ProjectSessionAssignmentModel.find({
        formAssignmentId: { $in: formAssignmentIds.map((id) => new Types.ObjectId(id)) },
      })
        .lean()
        .exec()
    : Promise.resolve([]);

/** Todas as designações vínculo→sessão do evento (só os ids) — agrupamento do live. */
export const findAssignmentsByEventId = (eventId: string) =>
  ProjectSessionAssignmentModel.find({ eventId: new Types.ObjectId(eventId) })
    .select("formAssignmentId eventSessionId")
    .lean()
    .exec();

export const findAssignmentsByEventSessionId = (eventSessionId: string) =>
  ProjectSessionAssignmentModel.find({ eventSessionId: new Types.ObjectId(eventSessionId) })
    .lean()
    .exec();

export const deleteAssignmentByFormAssignmentAndSession = (formAssignmentId: string, eventSessionId: string) =>
  ProjectSessionAssignmentModel.findOneAndDelete({
    formAssignmentId: new Types.ObjectId(formAssignmentId),
    eventSessionId: new Types.ObjectId(eventSessionId),
  });

/** Remove a designação (se houver) de 1 FormAssignment — usado quando o próprio FormAssignment é excluído. */
export const deleteAssignmentByFormAssignmentId = (formAssignmentId: string | Types.ObjectId) =>
  ProjectSessionAssignmentModel.deleteOne({
    formAssignmentId: new Types.ObjectId(String(formAssignmentId)),
  }).exec();

/** Remove em lote as designações de N FormAssignments — cascade de exclusão em lote/de projeto/de form. */
export const deleteAssignmentsByFormAssignmentIds = (formAssignmentIds: Array<string | Types.ObjectId>) =>
  formAssignmentIds.length
    ? ProjectSessionAssignmentModel.deleteMany({
        formAssignmentId: { $in: formAssignmentIds.map((id) => new Types.ObjectId(String(id))) },
      }).exec()
    : Promise.resolve(undefined);

export const deleteAssignmentsByEventSessionIds = (eventSessionIds: Array<string | Types.ObjectId>) =>
  eventSessionIds.length
    ? ProjectSessionAssignmentModel.deleteMany({ eventSessionId: { $in: eventSessionIds } }).exec()
    : Promise.resolve(undefined);

export const countAssignmentsByEventSessionId = (eventSessionId: string | Types.ObjectId) =>
  ProjectSessionAssignmentModel.countDocuments({
    eventSessionId: new Types.ObjectId(String(eventSessionId)),
  }).exec();

/**
 * Move designações de `fromSessionId` para `toSessionId` e devolve os ids (string) dos FormAssignments que de fato
 * mudaram de sessão. `formAssignmentIds` ausente = todas as da origem. O filtro sempre inclui a origem — um id que
 * já saiu dela (movido por outro usuário no meio do caminho) é ignorado, não erro. Não mexe no índice único de
 * `formAssignmentId`: só troca `eventSessionId` de um documento que já existe.
 */
export const moveAssignments = async (opts: {
  eventId: string;
  fromSessionId: string;
  toSessionId: string;
  formAssignmentIds?: string[];
}): Promise<string[]> => {
  const { eventId, fromSessionId, toSessionId, formAssignmentIds } = opts;
  const filter: Record<string, unknown> = {
    eventId: new Types.ObjectId(eventId),
    eventSessionId: new Types.ObjectId(fromSessionId),
  };
  if (formAssignmentIds) {
    filter.formAssignmentId = { $in: formAssignmentIds.map((id) => new Types.ObjectId(id)) };
  }

  const docs = await ProjectSessionAssignmentModel.find(filter).select("formAssignmentId").lean().exec();
  if (!docs.length) return [];

  const movedIds = docs.map((doc) => doc.formAssignmentId);
  await ProjectSessionAssignmentModel.updateMany(
    { ...filter, formAssignmentId: { $in: movedIds } },
    { $set: { eventSessionId: new Types.ObjectId(toSessionId) } },
  ).exec();

  return movedIds.map(String);
};

/** IDs (string) de EventSession com ao menos 1 designação ativa no evento. */
export const distinctAssignedSessionIdsByEvent = async (eventId: string): Promise<string[]> => {
  const ids = await ProjectSessionAssignmentModel.distinct("eventSessionId", {
    eventId: new Types.ObjectId(eventId),
  });
  return ids.map((id) => String(id));
};

export const ProjectSessionAssignmentRepository = {
  upsert: upsertAssignment,
  findByFormAssignmentId: findAssignmentByFormAssignmentId,
  findByFormAssignmentIds: findAssignmentsByFormAssignmentIds,
  findByEventSessionId: findAssignmentsByEventSessionId,
  findByEvent: findAssignmentsByEventId,
  deleteByFormAssignmentAndSession: deleteAssignmentByFormAssignmentAndSession,
  deleteByFormAssignmentId: deleteAssignmentByFormAssignmentId,
  deleteByFormAssignmentIds: deleteAssignmentsByFormAssignmentIds,
  deleteByEventSessionIds: deleteAssignmentsByEventSessionIds,
  countByEventSessionId: countAssignmentsByEventSessionId,
  move: moveAssignments,
  distinctAssignedSessionIdsByEvent,
};
