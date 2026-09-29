import { Types } from "mongoose";
import { AcademicEventModel } from "@domains/events/models/event.model";
import { EventMembershipModel } from "@domains/events/models/eventMembership.model";
import { EventInvitationModel } from "@domains/event-invitations/models/eventInvitation.model";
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
async function cascadeDeleteEventData(eventId: string): Promise<void> {
  const eventObjectId = new Types.ObjectId(eventId);

  const [projects, disciplines] = await Promise.all([
    ProjectModel.find({ eventId: eventObjectId }).select("_id image").lean(),
    DisciplineModel.find({ eventId }).select("_id image").lean(),
  ]);
  const projectIds = projects.map((p: any) => p._id);

  await Promise.all([
    EvaluationModel.deleteMany({ projectId: { $in: projectIds } }),
    ProjectModel.deleteMany({ eventId: eventObjectId }),
    DisciplineModel.deleteMany({ eventId }),
    FormModel.deleteMany({ eventId: eventObjectId }),
    FormAssignmentModel.deleteMany({ eventId: eventObjectId }),
    ProjectSessionAssignmentModel.deleteMany({ eventId: eventObjectId }),
    EventSessionModel.deleteMany({ eventId: eventObjectId }),
    EventInvitationModel.deleteMany({ eventId: eventObjectId }),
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

function deleteEventImageBestEffort(event: any): void {
  const imageId = event?.image?.imageId;
  if (imageId) {
    objectStorageService.deleteImage(imageId).catch(() => {});
  }
}

export const permanentDeleteEventById = async (id: string) => {
  const event = await AcademicEventModel.findOne({ _id: id, isDeleted: true }).lean();
  if (!event) return null;

  await cascadeDeleteEventData(id);
  deleteEventImageBestEffort(event);
  await AcademicEventModel.deleteOne({ _id: id });

  return event;
};

export const permanentDeleteEventsByIds = async (ids: string[]) => {
  const events = await AcademicEventModel.find({ _id: { $in: ids }, isDeleted: true }).lean();
  if (events.length === 0) return events;

  await Promise.all(events.map((e: any) => cascadeDeleteEventData(String(e._id))));
  events.forEach(deleteEventImageBestEffort);
  await AcademicEventModel.deleteMany({ _id: { $in: events.map((e: any) => e._id) } });

  return events;
};

export const permanentDeleteAllBinEvents = async () => {
  const events = await AcademicEventModel.find({ isDeleted: true }).lean();
  if (events.length === 0) return events;

  await Promise.all(events.map((e: any) => cascadeDeleteEventData(String(e._id))));
  events.forEach(deleteEventImageBestEffort);
  await AcademicEventModel.deleteMany({ isDeleted: true });

  return events;
};
