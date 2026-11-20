import { claimReportLogo } from "../helpers/reportLogoAssets.helper";
import { Types } from "mongoose";
import { GenerateReportInput } from "../dtos/generateReport.dto";
import { reportTitleRoot, resolveUniqueReportTitle } from "../helpers/uniqueReportTitle.helper";
import { resolveReportBlocks } from "./reportBlockCatalog.service";
import { createReport, findReportTitlesByOrigin, updateReportStatus } from "../repositories/report.repository";
import { enqueueGenerateReportJob } from "@resources/queues/workers/reports/generateReport/generateReport.job";
import { EvaluationModel } from "@domains/evaluations/models/evaluation.model";
import { UserModel } from "@domains/users/models/user.model";
import { DisciplineModel } from "@domains/discipline/models/discipline.model";
import { FormModel } from "@domains/forms/models/form.model";
import { resolveUserObjectId } from "@utils/helpers/user/resolveUserObjectId.helper";
import { BadRequestError, ForbiddenError, HttpError, NotFoundError } from "@utils/errors";
import { ReportGenerationOrigin } from "@app-types/models/report.model.types";
import { ReportGenerateResponse } from "@app-types/features/report/report.types";
import { getReportTypeDefinition } from "../constants/reportCatalog.constants";
import { ReportContextAdapter, getReportContext } from "../contexts";

export interface GenerateReportParams {
    input: GenerateReportInput;
    requesterUid: string;
    origin: ReportGenerationOrigin;
    scheduleId?: string;
}

/**
 * Resolve a origem efetiva (evento ou apresentação) do filtro pedido — nem todo tipo carrega o id da origem direto
 * (RDN §2). A autorização e o gate são checados contra a origem devolvida aqui, então o recurso pedido (projeto/
 * avaliação) TEM que pertencer a ela: sem essa checagem, quem gerencia a origem A leria dados da origem B mandando o id
 * de A junto com o `projectId`/`evaluationId` de B.
 */
const resolveOriginId = async (adapter: ReportContextAdapter, input: GenerateReportInput): Promise<string> => {
    let resourceOriginId: string | null = null;

    if (input.type === "project" && input.filters.projectId) {
        const project = await adapter.findProject(input.filters.projectId);
        if (!project) throw new NotFoundError("Projeto não encontrado.");
        resourceOriginId = project.originId;
    }

    if (input.type === "evaluation" && input.filters.evaluationId) {
        const evaluation = await EvaluationModel.findById(input.filters.evaluationId).select(adapter.evaluationOriginKey).lean().exec();
        if (!evaluation) throw new NotFoundError("Avaliação não encontrada.");
        const originId = evaluation[adapter.evaluationOriginKey];
        if (!originId) throw new BadRequestError("A avaliação não pertence a este tipo de origem.");
        resourceOriginId = String(originId);
    }

    const requested = input.filters[adapter.originKey];
    if (requested) {
        const requestedOriginId = String(new Types.ObjectId(requested));
        if (resourceOriginId && requestedOriginId !== resourceOriginId) {
            throw new BadRequestError("O recurso informado não pertence à origem do filtro.");
        }
        return requestedOriginId;
    }

    if (resourceOriginId) return resourceOriginId;

    throw new BadRequestError("Não foi possível determinar a origem do relatório a partir dos filtros informados.");
};

/** Nome do recurso que o relatório cobre, gravado no documento pra listagem não precisar de populate. */
const resolveSubjectName = async (adapter: ReportContextAdapter, input: GenerateReportInput, hasRanking: boolean): Promise<string | null> => {
    const { type, filters } = input;

    if (type === "project" && filters.projectId) {
        return (await adapter.findProject(filters.projectId))?.name ?? null;
    }

    if (type === "evaluation" && filters.evaluationId) {
        const evaluation = await EvaluationModel.findById(filters.evaluationId).select("formId projectId").lean().exec();
        if (!evaluation) return null;
        const [form, project] = await Promise.all([
            FormModel.findById(evaluation.formId).select("title").lean().exec(),
            adapter.findProject(String(evaluation.projectId)),
        ]);
        return [form?.title, project?.name].filter(Boolean).join(" · ") || null;
    }

    if (hasRanking && filters.disciplineId) {
        const discipline = await DisciplineModel.findById(filters.disciplineId).select("name").lean().exec();
        return discipline?.name ?? null;
    }

    return null;
};

/**
 * Orquestra autorização + gate de status (no adaptador do contexto) + validação de blocks + criação do `Report` +
 * enfileiramento do job de geração. Único service pros dois caminhos (ad-hoc via controller, agendado ao encerrar o
 * evento — `triggerOnEventCompleteSchedulesService`) — só `origin` muda (spec técnica §3).
 */
export const generateReportService = async (params: GenerateReportParams): Promise<ReportGenerateResponse> => {
    const { input, requesterUid, origin: trigger, scheduleId } = params;
    const adapter = getReportContext(input.context);
    const definition = getReportTypeDefinition(adapter.context, input.type);
    if (!definition) throw new BadRequestError(`O tipo "${input.type}" não existe neste contexto.`);

    const requester = await UserModel.findOne({ uid: requesterUid }).select("role").lean().exec();
    if (!requester) throw new ForbiddenError("Usuário não encontrado.");

    const origin = await adapter.loadOrigin(await resolveOriginId(adapter, input));
    const { persist, restrictedSelfService } = await adapter.authorize({
        origin,
        input,
        requesterUid,
        isAdmin: (requester as { role?: string }).role === "administrador",
        trigger,
    });

    // A disciplina do filtro tem que ser DESTA origem — senão o relatório sairia vazio sem explicação (D7.6).
    if (input.filters.disciplineId && !(await adapter.disciplineBelongs(origin.id, input.filters.disciplineId))) {
        throw new BadRequestError("A disciplina informada não pertence a esta origem.", "DISCIPLINE_NOT_IN_EVENT");
    }

    const { blocks, blockParams } = resolveReportBlocks(adapter.context, input.type, input.format, input.blocks, input.blockParams);
    const createdBy = await resolveUserObjectId(requesterUid);

    const requestedTitle = input.title ?? `Relatório de ${definition.titleLabel} — ${origin.name}`;
    const title = resolveUniqueReportTitle(requestedTitle, await findReportTitlesByOrigin(adapter.originKey, origin.id, reportTitleRoot(requestedTitle)));
    const oidOrNull = (id: string | undefined) => (id ? new Types.ObjectId(id) : null);

    const report = await createReport({
        title,
        context: adapter.context,
        type: input.type,
        format: input.format,
        status: "requested",
        description: undefined,
        blocks,
        blockParams,
        groupBy: input.groupBy ?? null,
        filters: {
            [adapter.originKey]: new Types.ObjectId(origin.id),
            projectId: oidOrNull(input.filters.projectId),
            evaluationId: oidOrNull(input.filters.evaluationId),
            disciplineId: oidOrNull(input.filters.disciplineId),
            dateRange: null,
        },
        // Override do request — o default da origem é resolvido pelo worker no momento da geração (spec técnica §5).
        appearance: (await claimReportLogo(input.appearance)) ?? null,
        ...adapter.originFields(origin),
        subjectName: await resolveSubjectName(adapter, input, definition.hasRanking),
        scheduleId: oidOrNull(scheduleId),
        autoGenerated: trigger === "scheduled",
        restrictedSelfService,
        persistRequested: persist,
        createdBy,
    });

    try {
        await enqueueGenerateReportJob(String(report._id), persist);
    } catch (err) {
        if (trigger === "adhoc") {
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
