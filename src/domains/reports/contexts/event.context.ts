import { isEventFinished } from "@app-types/features/event/event.structure.types";
import { getEventWithMembers } from "@domains/events/helpers/loadEventWithMembers.helper";
import { checkEventPermission } from "@domains/events/helpers/checkEventPermission.helper";
import { ProjectModel } from "@domains/projects/models/project.model";
import { EvaluationModel } from "@domains/evaluations/models/evaluation.model";
import { DisciplineModel } from "@domains/discipline/models/discipline.model";
import { resolveUserObjectId } from "@utils/helpers/user/resolveUserObjectId.helper";
import { ForbiddenError, HttpError, NotFoundError } from "@utils/errors";
import { Types } from "mongoose";
import {
    aggregateComparativeReport,
    aggregateEventEvaluationReport,
    aggregateEventReport,
    aggregateProjectReport,
} from "../aggregation/event.aggregation";
import { ReportContextAdapter } from "./reportContext.types";

export const eventReportContext: ReportContextAdapter = {
    context: "event",
    originKey: "eventId",
    evaluationOriginKey: "eventId",

    findProject: async (projectId) => {
        const project = await ProjectModel.findById(projectId).select("eventId name").lean().exec();
        return project ? { originId: String(project.eventId), name: project.name } : null;
    },

    loadOrigin: async (eventId) => {
        const event = await getEventWithMembers(eventId);
        if (!event) throw new NotFoundError("Evento não encontrado.");
        return { id: eventId, name: event.name };
    },

    /**
     * Gestão com `canGenerateReports` (ou admin) gera qualquer tipo. Sem a permissão, só a geração restrita do
     * avaliador (RDN §5.1): a própria avaliação, sempre efêmera. Manual exige o evento encerrado (§5.2); o agendado
     * ("ao encerrar") roda por dentro e é isento.
     */
    authorize: async ({ origin, input, requesterUid, isAdmin, trigger }) => {
        const event = await getEventWithMembers(origin.id);
        if (!event) throw new NotFoundError("Evento não encontrado.");

        let persist = input.persist;
        let restrictedSelfService = false;

        if (!isAdmin && !checkEventPermission(event, requesterUid, "canGenerateReports")) {
            const allowSelfService = event.settings?.reports?.allowEvaluatorSelfReports === true;
            if (!allowSelfService || input.type !== "evaluation" || !input.filters.evaluationId) {
                throw new ForbiddenError("Sem permissão para gerar relatórios neste evento.", "INSUFFICIENT_EVENT_PERMISSION");
            }
            const [evaluation, evaluatorObjectId] = await Promise.all([
                EvaluationModel.findById(input.filters.evaluationId).select("evaluatorId").lean().exec(),
                resolveUserObjectId(requesterUid),
            ]);
            const isOwnEvaluation = !!evaluation && !!evaluatorObjectId && String(evaluation.evaluatorId) === String(evaluatorObjectId);
            if (!isOwnEvaluation) {
                throw new ForbiddenError("Sem permissão para gerar este relatório.", "INSUFFICIENT_EVENT_PERMISSION");
            }
            restrictedSelfService = true;
            persist = false;
        }

        if (trigger === "adhoc" && !isEventFinished(event.status)) {
            throw new HttpError("Relatórios só podem ser gerados manualmente quando o evento estiver encerrado.", 409, "event_not_completed");
        }

        return { persist, restrictedSelfService };
    },

    canManageReports: async (eventId, requesterUid) => {
        const event = await getEventWithMembers(eventId);
        return !!event && checkEventPermission(event, requesterUid, "canGenerateReports");
    },

    defaultAppearance: async (eventId) => (await getEventWithMembers(eventId))?.settings?.reports?.appearance ?? null,

    disciplineBelongs: async (eventId, disciplineId) => !!(await DisciplineModel.exists({ _id: disciplineId, eventId, isDeleted: false })),

    originFields: (origin) => ({ eventId: new Types.ObjectId(origin.id), eventName: origin.name }),

    originNameOf: (report) => report.eventName ?? null,

    aggregators: {
        evaluation: aggregateEventEvaluationReport,
        project: aggregateProjectReport,
        event: aggregateEventReport,
        comparative: aggregateComparativeReport,
    },
};
