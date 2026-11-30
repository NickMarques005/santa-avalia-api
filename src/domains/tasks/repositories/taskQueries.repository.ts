// Consultas usadas por taskQueries.service (extraídas do service: só acesso a dados, sem regra).
import { AcademicEventModel } from "@domains/events/models/event.model";
import { ProjectModel } from "@domains/projects/models/project.model";
import { Types } from "mongoose";

export const findEventsForUserMemberEventIds = (actorObjectId: string) =>
    AcademicEventModel.find({ memberIds: actorObjectId, isDeleted: false })
        .select("_id")
        .lean();

export const findEventsForAttachEventLabels = (eventIds: string[]) =>
    AcademicEventModel.find({ _id: { $in: eventIds } }).select("name image").lean();

export const aggregateProjectsForProjectCountMapForEvents = (eventIds: string[]) =>
    ProjectModel.aggregate([
        { $match: { eventId: { $in: eventIds.map((id) => new Types.ObjectId(id)) }, isDeleted: false } },
        { $group: { _id: "$eventId", count: { $sum: 1 } } },
      ]);

export const findEventsForEventsWithPendingTasks = (memberEventIds: string[]) =>
    AcademicEventModel.find({ _id: { $in: memberEventIds }, isDeleted: false })
          .select("name image effectiveStartAt effectiveEndAt")
          .lean();
