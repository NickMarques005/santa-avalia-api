import { Types } from "mongoose";
import { PresentationModel } from "@domains/presentations/models/presentation.model";
import { PresentationProjectModel } from "@domains/presentations/models/presentation-project.model";
import { loadPresentationForActor } from "@domains/presentations/helpers/presentationAccess.helper";
import { DisciplineModel } from "@domains/discipline/models/discipline.model";
import { HttpError, NotFoundError } from "@utils/errors";
import {
    aggregatePresentationEvaluationReport,
    aggregatePresentationProjectReport,
    aggregatePresentationReport,
} from "../aggregation/presentation.aggregation";
import { ReportContextAdapter } from "./reportContext.types";

export const presentationReportContext: ReportContextAdapter = {
    context: "presentation",
    originKey: "presentationId",
    evaluationOriginKey: "presentationId",

    findProject: async (projectId) => {
        const project = await PresentationProjectModel.findById(projectId).select("presentationId name").lean().exec();
        return project ? { originId: String(project.presentationId), name: project.name } : null;
    },

    loadOrigin: async (presentationId) => {
        const presentation = await PresentationModel.findById(presentationId).select("name isDeleted").lean().exec();
        if (!presentation || presentation.isDeleted) throw new NotFoundError("Apresentação não encontrada.");
        return { id: presentationId, name: presentation.name };
    },

    /**
     * Só a gestão (criador, participante com `canManage` ou admin) gera — não há autoatendimento do avaliador (D2).
     * Só com a apresentação encerrada (D3): o relatório é a foto do resultado final.
     */
    authorize: async ({ origin, input, requesterUid }) => {
        const { doc } = await loadPresentationForActor(requesterUid, origin.id, "manage");
        if (doc.status !== "finished") {
            throw new HttpError("Relatórios só podem ser gerados quando a apresentação estiver encerrada.", 409, "presentation_not_finished");
        }
        return { persist: input.persist, restrictedSelfService: false };
    },

    canManageReports: async (presentationId, requesterUid) => {
        try {
            return (await loadPresentationForActor(requesterUid, presentationId, "view")).canManage;
        } catch {
            return false;
        }
    },

    // A apresentação não tem padrão de relatório: vale o global (logo padrão da Santa Avalia).
    defaultAppearance: async () => null,

    disciplineBelongs: async (presentationId, disciplineId) => !!(await DisciplineModel.exists({ _id: disciplineId, presentationId, isDeleted: false })),

    originFields: (origin) => ({ eventId: null, presentationId: new Types.ObjectId(origin.id), presentationName: origin.name }),

    originNameOf: (report) => report.presentationName ?? null,

    aggregators: {
        evaluation: aggregatePresentationEvaluationReport,
        project: aggregatePresentationProjectReport,
        presentation: aggregatePresentationReport,
    },
};
