import { claimReportLogo } from "../helpers/reportLogoAssets.helper";
import { isEventFinished } from "@app-types/features/event/event.structure.types";
import { Types } from "mongoose";
import { GenerateReportInput } from "../dtos/generateReport.dto";
import { resolveUniqueReportTitle } from "../helpers/uniqueReportTitle.helper";
import { resolveReportBlocks } from "./reportBlockCatalog.service";
import { createReport, findReportTitlesByEvent, updateReportStatus } from "../repositories/report.repository";
import { enqueueGenerateReportJob } from "@resources/queues/workers/reports/generateReport/generateReport.job";
import { getEventWithMembers } from "@domains/events/helpers/loadEventWithMembers.helper";
import { checkEventPermission } from "@domains/events/helpers/checkEventPermission.helper";
import { ProjectModel } from "@domains/projects/models/project.model";
import { EvaluationModel } from "@domains/evaluations/models/evaluation.model";
import { UserModel } from "@domains/users/models/user.model";
import { DisciplineModel } from "@domains/discipline/models/discipline.model";
import { FormModel } from "@domains/forms/models/form.model";
import { resolveUserObjectId } from "@utils/helpers/user/resolveUserObjectId.helper";
import { BadRequestError, ForbiddenError, HttpError, NotFoundError } from "@utils/errors";
import { ReportGenerationOrigin } from "@app-types/models/report.model.types";
import { ReportGenerateResponse } from "@app-types/features/report/report.types";

export interface GenerateReportParams {
    input: GenerateReportInput;
    requesterUid: string;
    origin: ReportGenerationOrigin;
    scheduleId?: string;
}

/**
 * Resolve o evento efetivo pro filtro pedido — nem todo tipo carrega `filters.eventId` direto (RDN §2).
 *
 * A autorização (RDN §5.1) e o gate de status (§5.2) são checados contra o evento
 * devolvido aqui, então o recurso pedido (projeto/avaliação) TEM que pertencer a ele:
 * sem essa checagem, quem tem `canGenerateReports` no evento A leria dados do evento B
 * mandando `filters.eventId = A` junto com o `projectId`/`evaluationId` de B.
 */
const resolveEventId = async (input: GenerateReportInput): Promise<string> => {
    let resourceEventId: string | null = null;

    if (input.type === "project" && input.filters.projectId) {
        const project = await ProjectModel.findById(input.filters.projectId).select("eventId").lean().exec();
        if (!project) throw new NotFoundError("Projeto não encontrado.");
        resourceEventId = String(project.eventId);
    }

    if (input.type === "evaluation" && input.filters.evaluationId) {
        const evaluation = await EvaluationModel.findById(input.filters.evaluationId).select("eventId").lean().exec();
        if (!evaluation) throw new NotFoundError("Avaliação não encontrada.");
        if (!evaluation.eventId) {
            throw new BadRequestError("Relatório de avaliação só é suportado para avaliações de evento.");
        }
        resourceEventId = String(evaluation.eventId);
    }

    if (input.filters.eventId) {
        const requestedEventId = String(new Types.ObjectId(input.filters.eventId));
        if (resourceEventId && requestedEventId !== resourceEventId) {
            throw new BadRequestError("O recurso informado não pertence ao evento do filtro.");
        }
        return requestedEventId;
    }

    if (resourceEventId) return resourceEventId;

    throw new BadRequestError("Não foi possível determinar o evento do relatório a partir dos filtros informados.");
};

/** Nome do recurso que o relatório cobre, gravado no documento pra listagem não precisar de populate. */
const resolveSubjectName = async (input: GenerateReportInput): Promise<string | null> => {
    const { type, filters } = input;

    if (type === "project" && filters.projectId) {
        const project = await ProjectModel.findById(filters.projectId).select("name").lean().exec();
        return project?.name ?? null;
    }

    if (type === "evaluation" && filters.evaluationId) {
        const evaluation = await EvaluationModel.findById(filters.evaluationId).select("formId projectId").lean().exec();
        if (!evaluation) return null;
        const [form, project] = await Promise.all([
            FormModel.findById(evaluation.formId).select("title").lean().exec(),
            ProjectModel.findById(evaluation.projectId).select("name").lean().exec(),
        ]);
        return [form?.title, project?.name].filter(Boolean).join(" · ") || null;
    }

    if (type === "comparative" && filters.disciplineId) {
        const discipline = await DisciplineModel.findById(filters.disciplineId).select("name").lean().exec();
        return discipline?.name ?? null;
    }

    return null;
};

/** Rótulo em PT do tipo, pro título padrão ("Relatório de avaliação — Feira X"). */
const REPORT_TYPE_TITLE_LABEL: Record<GenerateReportInput["type"], string> = {
    evaluation: "avaliação",
    project: "projeto",
    event: "evento",
    comparative: "comparativo",
};

/**
 * Orquestra autorização (RDN §5.1) + gate de status (RDN §5.2) + validação
 * de blocks + criação do `Report` + enfileiramento do job de geração. Único
 * service pros dois caminhos (ad-hoc via controller, scheduled via worker
 * `check-report-schedules`) — só `origin` muda (spec técnica §3).
 */
export const generateReportService = async (params: GenerateReportParams): Promise<ReportGenerateResponse> => {
    const { input, requesterUid, origin, scheduleId } = params;

    const requester = await UserModel.findOne({ uid: requesterUid }).select("role").lean().exec();
    if (!requester) throw new ForbiddenError("Usuário não encontrado.");

    const eventId = await resolveEventId(input);
    const event = await getEventWithMembers(eventId);
    if (!event) throw new NotFoundError("Evento não encontrado.");

    let persist = input.persist;
    let restrictedSelfService = false;

    const isAdmin = (requester as any).role === "administrador";
    const hasReportPermission = checkEventPermission(event, requesterUid, "canGenerateReports");

    if (!isAdmin && !hasReportPermission) {
        const allowSelfService = event.settings?.reports?.allowEvaluatorSelfReports === true;
        if (allowSelfService && input.type === "evaluation" && input.filters.evaluationId) {
            const evaluation = await EvaluationModel.findById(input.filters.evaluationId).select("evaluatorId").lean().exec();
            const evaluatorObjectId = await resolveUserObjectId(requesterUid);
            const isOwnEvaluation =
                !!evaluation && !!evaluatorObjectId && String(evaluation.evaluatorId) === String(evaluatorObjectId);

            if (!isOwnEvaluation) {
                throw new ForbiddenError("Sem permissão para gerar este relatório.", "INSUFFICIENT_EVENT_PERMISSION");
            }
            restrictedSelfService = true;
            persist = false;
        } else {
            throw new ForbiddenError("Sem permissão para gerar relatórios neste evento.", "INSUFFICIENT_EVENT_PERMISSION");
        }
    }

    // Gate de status (RDN §5.2) — só geração ad-hoc; scheduled é isenta (roda internamente via job).
    if (origin === "adhoc" && !isEventFinished(event.status)) {
        throw new HttpError(
            "Relatórios só podem ser gerados manualmente quando o evento estiver encerrado.",
            409,
            "event_not_completed",
        );
    }

    // A disciplina do filtro tem que ser DESTE evento — senão o relatório sairia vazio sem explicação (D7.6).
    if (input.filters.disciplineId) {
        const belongs = await DisciplineModel.exists({ _id: input.filters.disciplineId, eventId, isDeleted: false });
        if (!belongs) throw new BadRequestError("A disciplina informada não pertence a este evento.", "DISCIPLINE_NOT_IN_EVENT");
    }

    const { blocks, blockParams } = resolveReportBlocks(input.type, input.format, input.blocks, input.blockParams);
    const createdBy = await resolveUserObjectId(requesterUid);

    const requestedTitle = input.title ?? `Relatório de ${REPORT_TYPE_TITLE_LABEL[input.type]} — ${event.name}`;
    const title = resolveUniqueReportTitle(
        requestedTitle,
        await findReportTitlesByEvent(eventId, requestedTitle.replace(/s(d+)$/, "")),
    );

    const report = await createReport({
        title,
        type: input.type,
        format: input.format,
        status: "requested",
        description: undefined,
        blocks,
        blockParams,
        groupBy: input.groupBy ?? null,
        filters: {
            eventId: new Types.ObjectId(eventId),
            projectId: input.filters.projectId ? new Types.ObjectId(input.filters.projectId) : null,
            evaluationId: input.filters.evaluationId ? new Types.ObjectId(input.filters.evaluationId) : null,
            disciplineId: input.filters.disciplineId ? new Types.ObjectId(input.filters.disciplineId) : null,
            dateRange: input.filters.dateRange
                ? { start: new Date(input.filters.dateRange.start), end: new Date(input.filters.dateRange.end) }
                : null,
        },
        // Override do request — o default do evento é resolvido pelo worker no momento da geração (spec técnica §5).
        appearance: (await claimReportLogo(input.appearance)) ?? null,
        eventId: new Types.ObjectId(eventId),
        eventName: event.name,
        subjectName: await resolveSubjectName(input),
        scheduleId: scheduleId ? new Types.ObjectId(scheduleId) : null,
        autoGenerated: origin === "scheduled",
        restrictedSelfService,
        persistRequested: persist,
        createdBy,
    });

    try {
        await enqueueGenerateReportJob(String(report._id), persist);
    } catch (err) {
        if (origin === "adhoc") {
            // Quem pediu recebe o erro na hora: marca o relatório como falho para não sobrar um registro órfão que
            // a recuperação automática geraria depois, sem o usuário saber.
            await updateReportStatus(String(report._id), {
                status: "failed",
                errorMessage: "Fila de geração indisponível no momento do pedido.",
            }).catch(() => undefined);
            console.error("(generateReportService) Falha ao enfileirar a geração do relatório:", err);
            throw new HttpError(
                "Não foi possível iniciar a geração do relatório agora. Tente novamente em instantes.",
                503,
                "REPORT_QUEUE_UNAVAILABLE",
            );
        }
        // Agendado (nenhum usuário esperando): o documento fica em `requested` e o loop de manutenção o reenfileira.
        console.error("(generateReportService) Falha ao enfileirar relatório agendado — será recuperado pelo varredor:", err);
    }

    return { reportId: String(report._id), status: "requested" };
};
