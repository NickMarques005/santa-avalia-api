import { Types } from "mongoose";
import { AcademicEventModel } from "@domains/events/models/event.model";
import { EventMembershipModel } from "@domains/events/models/eventMembership.model";
import { EventInvitationModel } from "@domains/event-invitations/models/eventInvitation.model";
import { ExternalEvaluatorInviteModel } from "@domains/externalEvaluators/models/externalEvaluatorInvite.model";
import { EventActivityModel } from "@domains/activities/models/eventActivity.model";
import { ActivityLastSeenModel } from "@domains/activities/models/activityLastSeen.model";
import { FormModel } from "@domains/forms/models/form.model";
import { FormAssignmentModel } from "@domains/formAssignments/models/formAssignment.model";
import { ProjectSessionAssignmentModel } from "@domains/eventSessions/models/projectSessionAssignment.model";
import { EventSessionModel } from "@domains/eventSessions/models/eventSession.model";
import { TaskModel } from "@domains/tasks/models/task.model";
import { DisciplineModel } from "@domains/discipline/models/discipline.model";
import { ProjectModel } from "@domains/projects/models/project.model";
import { EvaluationModel } from "@domains/evaluations/models/evaluation.model";
import { escapeRegex } from "@domains/users/helpers/format.helpers";
import { objectStorageService } from "@resources/storage/services/objectStorage.service";
import { reportStorageService } from "@resources/storage/services/reportStorage.service";
import { attachmentStorageService } from "@resources/storage/services/attachmentStorage.service";
import { evaluationAttachmentsPrefix } from "@domains/evaluations/utils/attachments/evaluationAttachment.helper";
import { ReportModel } from "@domains/reports/models/report.model";
import { ReportScheduleModel } from "@domains/reports/models/reportSchedule.model";
import { ReportShareLinkModel } from "@domains/reports/models/reportShareLink.model";
import { releaseReportLogo } from "@domains/reports/helpers/reportLogoAssets.helper";

function buildBinEventQuery(search?: string) {
  const query: Record<string, any> = { isDeleted: true };
  if (search && search.trim().length > 0) {
    query.name = new RegExp(escapeRegex(search.trim()), "i");
  }
  return query;
}

export const findBinEvents = async ({
  search,
  skip = 0,
  limit = 10,
}: {
  search?: string;
  skip?: number;
  limit?: number;
}) => {
  const query = buildBinEventQuery(search);
  return AcademicEventModel.find(query).sort({ deletedAt: -1 }).skip(skip).limit(limit).lean();
};

export const countBinEvents = async ({ search }: { search?: string }): Promise<number> => {
  return AcademicEventModel.countDocuments(buildBinEventQuery(search)).exec();
};

export const findBinEventsByIds = async (ids: string[]) =>
  AcademicEventModel.find({ _id: { $in: ids }, isDeleted: true }).lean();

export const findAllBinEvents = async () =>
  AcademicEventModel.find({ isDeleted: true }).lean();

export const restoreBinEventById = async (id: string) =>
  AcademicEventModel.findOneAndUpdate(
    { _id: id, isDeleted: true },
    { $set: { isDeleted: false, deletedAt: null, deletedBy: null } },
    { new: true },
  ).lean();

export const restoreBinEventsByIds = async (ids: string[]) =>
  AcademicEventModel.updateMany(
    { _id: { $in: ids }, isDeleted: true },
    { $set: { isDeleted: false, deletedAt: null, deletedBy: null } },
  );

export const restoreAllBinEvents = async () =>
  AcademicEventModel.updateMany(
    { isDeleted: true },
    { $set: { isDeleted: false, deletedAt: null, deletedBy: null } },
  );

/**
 * Exclusão permanente em cascata — decisão de produto (RDN item 8): o evento
 * já passou pela lixeira antes disso, então não há razão pra bloquear por
 * depêndencias vivas. Apaga tudo que referencia o eventId; limpeza de imagens
 * no Cloudinary é best-effort e nunca bloqueia a exclusão.
 */
async function cascadeDeleteEventData(eventId: string, event?: any): Promise<void> {
  const eventObjectId = new Types.ObjectId(eventId);

  await cascadeDeleteEventReports(eventObjectId, event);

  const [projects, disciplines] = await Promise.all([
    ProjectModel.find({ eventId: eventObjectId }).select("_id image").lean(),
    DisciplineModel.find({ eventId }).select("_id image").lean(),
  ]);
  const projectIds = projects.map((p: any) => p._id);

  // Anexos das respostas (storage privado) saem junto com as avaliações; best-effort, nunca bloqueia a exclusão.
  const evaluationsWithFiles = await EvaluationModel.find({ projectId: { $in: projectIds }, "attachments.0": { $exists: true } })
    .select("_id")
    .lean();
  await Promise.allSettled(evaluationsWithFiles.map((item) => attachmentStorageService.deleteByPrefix(evaluationAttachmentsPrefix(String(item._id)))));

  await Promise.all([
    EvaluationModel.deleteMany({ projectId: { $in: projectIds } }),
    ProjectModel.deleteMany({ eventId: eventObjectId }),
    DisciplineModel.deleteMany({ eventId }),
    FormModel.deleteMany({ eventId: eventObjectId }),
    FormAssignmentModel.deleteMany({ eventId: eventObjectId }),
    ProjectSessionAssignmentModel.deleteMany({ eventId: eventObjectId }),
    EventSessionModel.deleteMany({ eventId: eventObjectId }),
    EventInvitationModel.deleteMany({ eventId: eventObjectId }),
    // Nome + e-mail de quem não tem conta (LGPD): sai junto com o evento.
    ExternalEvaluatorInviteModel.deleteMany({ eventId: eventObjectId }),
    EventMembershipModel.deleteMany({ eventId: eventObjectId }),
    EventActivityModel.deleteMany({ eventId: eventObjectId }),
    ActivityLastSeenModel.deleteMany({ eventId: eventObjectId }),
    TaskModel.deleteMany({ eventId: eventObjectId }),
  ]);

  const imageIds = [
    ...projects.map((p: any) => p.image?.imageId).filter(Boolean),
    ...disciplines.map((d: any) => d.image?.imageId).filter(Boolean),
  ];
  if (imageIds.length > 0) {
    Promise.allSettled(imageIds.map((imgId: string) => objectStorageService.deleteImage(imgId)));
  }
}

/**
 * Relatórios, agendamentos e links de compartilhamento do evento: arquivos no R2 (best-effort) e as referências da logo
 * (a do padrão do evento, a de cada agendamento e a congelada em cada relatório) — sem isso a logo ficaria viva para sempre.
 */
async function cascadeDeleteEventReports(eventObjectId: Types.ObjectId, event?: any): Promise<void> {
  const [reports, schedules] = await Promise.all([
    ReportModel.find({ eventId: eventObjectId }).select("_id storageKey appearance").lean(),
    ReportScheduleModel.find({ eventId: eventObjectId }).select("reportConfig.appearance").lean(),
  ]);
  const reportIds = reports.map((r: any) => r._id);

  await Promise.allSettled(reports.filter((r: any) => r.storageKey).map((r: any) => reportStorageService.deleteReportFile(r.storageKey)));
  await Promise.all([
    ReportShareLinkModel.deleteMany({ reportId: { $in: reportIds } }),
    ReportModel.deleteMany({ eventId: eventObjectId }),
    ReportScheduleModel.deleteMany({ eventId: eventObjectId }),
  ]);
  await Promise.allSettled([
    ...reports.map((r: any) => releaseReportLogo(r.appearance)),
    ...schedules.map((s: any) => releaseReportLogo(s.reportConfig?.appearance)),
    releaseReportLogo(event?.settings?.reports?.appearance),
  ]);
}

function deleteEventImageBestEffort(event: any): void {
  const imageId = event?.image?.imageId;
  if (imageId) {
    objectStorageService.deleteImage(imageId).catch(() => {});
  }
}

export const permanentDeleteEventById = async (id: string) => {
  const event = await AcademicEventModel.findOne({ _id: id, isDeleted: true }).lean();
  if (!event) return null;

  await cascadeDeleteEventData(id, event);
  deleteEventImageBestEffort(event);
  await AcademicEventModel.deleteOne({ _id: id });

  return event;
};

export const permanentDeleteEventsByIds = async (ids: string[]) => {
  const events = await AcademicEventModel.find({ _id: { $in: ids }, isDeleted: true }).lean();
  if (events.length === 0) return events;

  await Promise.all(events.map((e: any) => cascadeDeleteEventData(String(e._id), e)));
  events.forEach(deleteEventImageBestEffort);
  await AcademicEventModel.deleteMany({ _id: { $in: events.map((e: any) => e._id) } });

  return events;
};

export const permanentDeleteAllBinEvents = async () => {
  const events = await AcademicEventModel.find({ isDeleted: true }).lean();
  if (events.length === 0) return events;

  await Promise.all(events.map((e: any) => cascadeDeleteEventData(String(e._id), e)));
  events.forEach(deleteEventImageBestEffort);
  await AcademicEventModel.deleteMany({ isDeleted: true });

  return events;
};
