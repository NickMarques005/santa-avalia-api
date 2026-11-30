import { isEventFinished } from "@app-types/features/event/event.structure.types";
import { Types } from "mongoose";
import { NotFoundError } from "@utils/errors";
import { resolveUserObjectId } from "@utils/helpers/user/resolveUserObjectId.helper";
import { AcademicEvent } from "@app-types/features/event/event.types";
import { EvaluationsRepository } from "../repositories/evaluations.repository";
import {
    ProjectResultRepository as Repo,
    type AssignmentRow,
    type CompletedEvaluationRow,
    type ConsolidationEventRow,
    type FormRow,
    type ProjectResultPayload,
    type ProjectResultRow,
} from "../repositories/projectResult.repository";
import {
    consolidateAssignment,
    consolidateProject,
    rankResults,
    type AssignmentConsolidation,
    type ConsolidationEvaluationInput,
    type ProjectConsolidation,
} from "../utils/consolidation/consolidation.helper";
import { evaluatorKeyOf, externalEvaluatorNameOf, isExternalEvaluation, isInvitedAccountEvaluation, memberEvaluatorIdOf } from "../utils/evaluatorIdentity.helper";
import { resolveRevision, type RevisionPatch } from "../utils/consolidation/revision.helper";
import { DEFAULT_MAX_SCORE, resolveGradeMode, resolveMaxScore, roundGrade } from "../utils/scoring/gradeMode.helper";
import type {
    ConsolidatedEntryDto,
    ConsolidatedResultDto,
    EventResultItemDto,
    EventResultsDto,
    ProjectResultDto,
    ResultRevisionDto,
} from "../dtos/consolidation.dto";

/**
 * Consolidação das avaliações. O motor é puro (`utils/consolidation`); aqui ficam o carregamento dos dados, o
 * cache `project_results` e o recálculo.
 *
 * Fluxo: submit/reabrir/descartar/restaurar ⇒ `markResultStale` (barato, upsert) ⇒ a tarefa `project-results` do loop de
 * manutenção recalcula passado o debounce. A leitura (`getProjectResult`/`getEventResults`) recalcula na hora quem ainda
 * está defasado, então a tela nunca mostra o valor de antes do clique. O Mongo é a fonte da verdade — perder o cache
 * (ou nunca tê-lo criado) só custa um recálculo.
 */

/** Idade mínima do `staleAt` para a varredura recalcular — junta a rajada de envios de uma sessão numa passada só. */
export const RESULT_RECOMPUTE_DEBOUNCE_MS = 15_000;
const SWEEP_BATCH_LIMIT = 50;

// ---------------------------------------------------------------------------------------------- cálculo (sem I/O)

export interface ConsolidationData {
    event: Pick<ConsolidationEventRow, "method" | "outlierThresholdPoints"> & Partial<Pick<ConsolidationEventRow, "displayMaxScore">>;
    assignments: AssignmentRow[];
    forms: Map<string, FormRow>;
    evaluations: CompletedEvaluationRow[];
}

export interface AssignmentComputation {
    assignment: AssignmentRow;
    maxScore: number;
    consolidation: AssignmentConsolidation;
}

const toInput = (row: CompletedEvaluationRow): ConsolidationEvaluationInput => ({
    id: String(row._id),
    // Externo entra com chave própria (fora do mapa de pesos dos membros ⇒ peso médio, como no Vínculo Aberto).
    evaluatorId: evaluatorKeyOf(row),
    finalPercentage: typeof row.finalPercentage === "number" ? row.finalPercentage : null,
    discarded: row.discarded === true,
});

const weightsOf = (assignment: AssignmentRow): Map<string, number | null> =>
    new Map((assignment.gradedEvaluators ?? []).map((entry) => [String(entry.userId), entry.consolidationWeight ?? null]));

const maxScoreOf = (form: FormRow | undefined): number => (form ? resolveMaxScore(form as Parameters<typeof resolveMaxScore>[0]) : DEFAULT_MAX_SCORE);

/** Consolida UM vínculo. Puro. */
export const computeAssignment = (
    data: Pick<ConsolidationData, "event" | "forms" | "evaluations">,
    assignment: AssignmentRow,
): AssignmentComputation => {
    const inputs = data.evaluations.filter((row) => String(row.formAssignmentId) === String(assignment._id)).map(toInput);
    const maxScore = maxScoreOf(data.forms.get(String(assignment.formId)));
    const consolidation = consolidateAssignment({
        evaluations: inputs,
        method: data.event.method,
        weightByEvaluator: weightsOf(assignment),
        outlierThresholdPoints: data.event.outlierThresholdPoints,
        maxScore,
    });
    return { assignment, maxScore, consolidation };
};

export interface ProjectComputation {
    perAssignment: AssignmentComputation[];
    project: ProjectConsolidation;
}

/** Consolida o projeto inteiro a partir dos dados carregados. Puro. */
export const computeProject = (data: ConsolidationData): ProjectComputation => {
    const perAssignment = data.assignments.map((assignment) => computeAssignment(data, assignment));
    const project = consolidateProject(
        perAssignment.map((item) => ({
            formAssignmentId: String(item.assignment._id),
            formId: String(item.assignment.formId),
            relativeWeight: item.assignment.relativeWeight ?? null,
            maxScore: item.maxScore,
            consolidation: item.consolidation,
        })),
        data.event.displayMaxScore,
    );
    return { perAssignment, project };
};

const oid = (id: string) => new Types.ObjectId(id);

export const toResultPayload = (
    event: Pick<ConsolidationEventRow, "method" | "status">,
    project: ProjectConsolidation,
    now: Date,
    final = false,
): ProjectResultPayload => ({
    finalPercentage: project.finalPercentage,
    displayScore: project.displayScore,
    displayMaxScore: project.displayMaxScore,
    perFormScores: project.perFormScores.map((score) => ({
        formAssignmentId: oid(score.formAssignmentId),
        formId: oid(score.formId),
        relativeWeight: score.relativeWeight,
        maxScore: score.maxScore,
        percentage: score.percentage,
        score: score.score,
        evaluationsCount: score.evaluationsCount,
        discardedCount: score.discardedCount,
        outlierEvaluationIds: score.outlierEvaluationIds.map(oid),
    })),
    evaluationsCount: project.evaluationsCount,
    status: final || isEventFinished(event.status) ? "final" : "provisional",
    method: event.method,
    computedAt: now,
});

// ------------------------------------------------------------------------------------------------- recálculo / cache

const loadProjectData = async (event: ConsolidationEventRow, projectId: string): Promise<ConsolidationData> => {
    const assignments = await Repo.findAssignmentsByProject(event.id, projectId);
    const [forms, evaluations] = await Promise.all([
        Repo.findFormsForConsolidation(Array.from(new Set(assignments.map((assignment) => String(assignment.formId))))),
        Repo.findCompletedEvaluationsByAssignments(assignments.map((assignment) => String(assignment._id))),
    ]);
    return { event, assignments, forms: new Map(forms.map((form) => [String(form._id), form])), evaluations };
};

/**
 * Recalcula e grava o resultado do projeto (+ `Project.totalGrade`). `null` = evento inexistente.
 * Com o evento já congelado a nota só muda por correção do organizador: se mudou, o resultado ganha
 * `revisedAt`/`revision` (`resolveRevision`). O retorno carrega o estado de fechamento/revisão para o DTO.
 */
export const recomputeProjectResult = async (
    eventId: string,
    projectId: string,
    opts: { event?: ConsolidationEventRow | null; expectedStaleAt?: Date | null; now?: Date; final?: boolean } = {},
): Promise<ProjectResultPayload | null> => {
    const event = opts.event ?? (await Repo.findEventForConsolidation(eventId));
    if (!event) return null;
    const now = opts.now ?? new Date();

    const { project } = computeProject(await loadProjectData(event, projectId));
    const payload = toResultPayload(event, project, now, opts.final);

    const frozen = !!event.rankFrozenAt;
    const previous = frozen ? await Repo.findProjectResult(eventId, projectId) : null;
    const revision: RevisionPatch | null = resolveRevision({ frozen, previous, nextPercentage: payload.finalPercentage, now });
    // A escala de exibição mudou depois do encerramento: a nota "de fechamento" acompanha (o percentual é o mesmo).
    const closingDisplayScore =
        typeof previous?.closingPercentage === "number" && previous.displayMaxScore !== payload.displayMaxScore
            ? roundGrade((previous.closingPercentage / 100) * payload.displayMaxScore)
            : undefined;

    await Repo.saveProjectResult(
        eventId,
        projectId,
        { ...payload, ...(closingDisplayScore !== undefined && { closingDisplayScore }), ...revision },
        opts.expectedStaleAt ?? null,
    );
    await Repo.setProjectTotalGrade(projectId, payload.displayScore, now);
    if (!frozen) return payload;
    return {
        ...payload,
        closingPercentage: previous?.closingPercentage ?? null,
        closingDisplayScore: closingDisplayScore ?? previous?.closingDisplayScore ?? null,
        revisedAt: previous?.revisedAt ?? null,
        revision: previous?.revision ?? 0,
        ...revision,
    };
};

/** Marca o resultado do projeto como defasado. Best-effort: nunca derruba o fluxo que mudou a avaliação. */
export const markResultStale = async (eventId: string | null | undefined, projectId: string): Promise<void> => {
    if (!eventId) return;
    try {
        await Repo.markProjectResultStale(eventId, projectId, new Date());
    } catch (err) {
        console.error("(consolidation) Falha ao marcar resultado defasado:", err);
    }
};

/**
 * A escala do evento pode ter mudado (formulário de outra escala vinculado, removido ou revisado — modo automático):
 * os resultados gravados na escala antiga viram defasados e a varredura os recalcula na nova. Sem isso, o ranking
 * parcial, os relatórios e `Project.totalGrade` misturariam escalas até o encerramento. Best-effort: nunca lança.
 */
export const refreshEventResultScale = async (eventId: string | null | undefined): Promise<void> => {
    if (!eventId) return;
    try {
        const event = await Repo.findEventForConsolidation(eventId);
        if (event) await Repo.markOtherScaleResultsStale(eventId, event.displayMaxScore, new Date());
    } catch (err) {
        console.error("(consolidation) Falha ao conferir a escala dos resultados do evento:", err);
    }
};

/**
 * Recalcula TODOS os projetos do evento que têm avaliação concluída ou resultado gravado. Usado no encerramento (o
 * resultado passa a `final`) e por quem precisar de uma passada completa.
 */
export const recomputeEventResults = async (eventId: string, opts: { final?: boolean } = {}): Promise<{ recomputed: number }> => {
    const event = await Repo.findEventForConsolidation(eventId);
    if (!event) return { recomputed: 0 };
    const [existing, withEvaluations] = await Promise.all([Repo.findProjectResultsByEvent(eventId), Repo.findProjectIdsWithCompletedEvaluations(eventId)]);
    const projectIds = new Set([...existing.map((row) => String(row.projectId)), ...withEvaluations]);
    for (const projectId of projectIds) await recomputeProjectResult(eventId, projectId, { event, final: opts.final });
    return { recomputed: projectIds.size };
};

export interface FreezeReport {
    recomputed: number;
    /** `true` só se ESTA chamada gravou o marcador (já congelado/evento não encerrado ⇒ `false`). */
    frozen: boolean;
}

/**
 * Congela os resultados no encerramento — passo PÓS-virada de `completeEvent`, antes dos efeitos finais
 * (relatórios `on_event_complete`, avisos): com o evento `completed` ninguém mais envia avaliação, então este
 * recálculo é o definitivo (o antigo pré-passo tinha janela: submit entre ele e a virada). Ordem: recalcular tudo como
 * `final` → snapshot de fechamento (`closing*`) → marcador `lifecycle.rankFrozenAt` (set-once). O marcador só entra
 * no fim: falha no meio propaga (retry do job/reconciliador) e refazer é idempotente. A partir dele, mudança de nota
 * = revisão. Evento não encerrado ⇒ no-op.
 */
export const freezeEventResults = async (eventId: string, now: Date = new Date()): Promise<FreezeReport> => {
    const event = await Repo.findEventForConsolidation(eventId);
    if (!event || !isEventFinished(event.status) || event.rankFrozenAt) return { recomputed: 0, frozen: false };

    const { recomputed } = await recomputeEventResults(eventId, { final: true });
    await Repo.snapshotClosingResults(eventId);
    const frozen = await Repo.claimRankFreeze(eventId, now);
    return { recomputed, frozen };
};

export interface ResultSweepReport {
    candidates: number;
    recomputed: number;
    failed: number;
}

/** Tarefa do loop de manutenção: recalcula os resultados defasados há mais que o debounce. Idempotente. */
export const runProjectResultsSweep = async (now: Date = new Date()): Promise<ResultSweepReport> => {
    const refs = await Repo.findStaleResultRefs(new Date(now.getTime() - RESULT_RECOMPUTE_DEBOUNCE_MS), SWEEP_BATCH_LIMIT);
    const events = new Map<string, ConsolidationEventRow | null>();
    let recomputed = 0;
    let failed = 0;
    for (const ref of refs) {
        try {
            if (!events.has(ref.eventId)) events.set(ref.eventId, await Repo.findEventForConsolidation(ref.eventId));
            const event = events.get(ref.eventId);
            if (!event) {
                failed += 1;
                continue;
            }
            await recomputeProjectResult(ref.eventId, ref.projectId, { event, expectedStaleAt: ref.staleAt, now });
            recomputed += 1;
        } catch (err) {
            failed += 1;
            console.error(`(consolidation) Falha ao recalcular o resultado do projeto ${ref.projectId}:`, err);
        }
    }
    return { candidates: refs.length, recomputed, failed };
};

// ------------------------------------------------------------------------------------------------------- leituras

const iso = (value?: Date | null): string | null => (value ? new Date(value).toISOString() : null);

const toRevisionDto = (row?: Pick<ProjectResultPayload, "closingDisplayScore" | "revisedAt" | "revision"> | null): ResultRevisionDto => ({
    revised: (row?.revision ?? 0) > 0,
    revision: row?.revision ?? 0,
    revisedAt: iso(row?.revisedAt),
    closingDisplayScore: row?.closingDisplayScore ?? null,
});

const rowToPayload = (row: ProjectResultRow): ProjectResultPayload => row;

/** Resultado atual do projeto: recalcula na hora se estiver defasado ou nunca tiver sido calculado. */
const ensureFreshResult = async (event: ConsolidationEventRow, projectId: string): Promise<ProjectResultPayload> => {
    const row = await Repo.findProjectResult(event.id, projectId);
    if (row && !row.staleAt) return rowToPayload(row);
    const fresh = await recomputeProjectResult(event.id, projectId, { event, expectedStaleAt: row?.staleAt ?? null });
    return fresh as ProjectResultPayload;
};

const requireEvent = async (eventId: string): Promise<ConsolidationEventRow> => {
    const event = await Repo.findEventForConsolidation(eventId);
    if (!event) throw new NotFoundError("Evento não encontrado.");
    return event;
};

export const getEventResultsService = async (eventId: string): Promise<EventResultsDto> => {
    const event = await requireEvent(eventId);

    // Defasados + projetos com avaliação concluída que nunca ganharam resultado (marcação perdida) são recalculados agora.
    const [stale, existing, withEvaluations] = await Promise.all([
        Repo.findStaleResultRefsByEvent(eventId),
        Repo.findProjectResultsByEvent(eventId),
        Repo.findProjectIdsWithCompletedEvaluations(eventId),
    ]);
    const known = new Set(existing.map((row) => String(row.projectId)));
    const toRecompute = new Map<string, Date | null>();
    for (const ref of stale) toRecompute.set(ref.projectId, ref.staleAt);
    // Gravado em outra escala (configuração trocada, formulário com escala nova): recalcula para o ranking ficar numa só.
    for (const row of existing) {
        const projectId = String(row.projectId);
        if (row.displayMaxScore !== event.displayMaxScore && !toRecompute.has(projectId)) toRecompute.set(projectId, null);
    }
    for (const projectId of withEvaluations) if (!known.has(projectId) && !toRecompute.has(projectId)) toRecompute.set(projectId, null);
    for (const [projectId, staleAt] of toRecompute) await recomputeProjectResult(eventId, projectId, { event, expectedStaleAt: staleAt });

    const [rows, projects] = await Promise.all([
        toRecompute.size > 0 ? Repo.findProjectResultsByEvent(eventId) : Promise.resolve(existing),
        Repo.findRankableProjects(eventId),
    ]);
    const byProject = new Map(rows.map((row) => [String(row.projectId), row]));

    const ranked = rankResults(
        projects.map((project) => ({
            projectId: project.id,
            name: project.name,
            image: project.image,
            finalPercentage: byProject.get(project.id)?.finalPercentage ?? null,
        })),
    );

    const items: EventResultItemDto[] = ranked.map(({ item, rank, tied }) => {
        const row = byProject.get(item.projectId);
        return {
            projectId: item.projectId,
            projectName: item.name ?? "",
            projectImage: item.image,
            rank,
            tied,
            finalPercentage: row?.finalPercentage ?? null,
            displayScore: row?.displayScore ?? null,
            displayMaxScore: row?.displayMaxScore ?? DEFAULT_MAX_SCORE,
            evaluationsCount: row?.evaluationsCount ?? 0,
            formsCount: row?.perFormScores?.length ?? 0,
            outlierCount: (row?.perFormScores ?? []).reduce((sum, form) => sum + (form.outlierEvaluationIds?.length ?? 0), 0),
            computedAt: iso(row?.computedAt),
            ...toRevisionDto(row),
        };
    });
    const rankedCount = items.filter((item) => item.rank !== null).length;

    return {
        eventId,
        status: isEventFinished(event.status) ? "final" : "provisional",
        frozenAt: iso(event.rankFrozenAt),
        resultsPublishedAt: iso(event.resultsPublishedAt),
        method: event.method,
        summary: {
            totalProjects: items.length,
            rankedCount,
            unrankedCount: items.length - rankedCount,
            revisedCount: items.filter((item) => item.revised).length,
        },
        items,
    };
};

export const getProjectResultService = async (eventId: string, projectId: string): Promise<ProjectResultDto> => {
    const event = await requireEvent(eventId);
    const project = await Repo.findProjectInEvent(eventId, projectId);
    if (!project) throw new NotFoundError("Projeto não encontrado neste evento.");

    const result = await ensureFreshResult(event, projectId);

    const [rows, forms] = await Promise.all([
        Repo.findProjectResultsByEvent(eventId),
        Repo.findFormsForConsolidation(Array.from(new Set(result.perFormScores.map((score) => String(score.formId))))),
    ]);
    const formTitles = new Map(forms.map((form) => [String(form._id), form.title ?? null]));
    const ranking = rankResults(rows.map((row) => ({ projectId: String(row.projectId), finalPercentage: row.finalPercentage ?? null })));
    const position = ranking.find((entry) => entry.item.projectId === projectId);

    return {
        projectId,
        projectName: project.name,
        status: result.status,
        method: result.method,
        finalPercentage: result.finalPercentage,
        displayScore: result.displayScore,
        displayMaxScore: result.displayMaxScore,
        evaluationsCount: result.evaluationsCount,
        rank: position?.rank ?? null,
        tied: position?.tied ?? false,
        rankedCount: ranking.filter((entry) => entry.rank !== null).length,
        perFormScores: result.perFormScores.map((score) => ({
            formAssignmentId: String(score.formAssignmentId),
            formId: String(score.formId),
            formTitle: formTitles.get(String(score.formId)) ?? null,
            relativeWeight: score.relativeWeight,
            maxScore: score.maxScore,
            percentage: score.percentage,
            score: score.score,
            evaluationsCount: score.evaluationsCount,
            discardedCount: score.discardedCount,
            outlierEvaluationIds: score.outlierEvaluationIds.map(String),
        })),
        computedAt: iso(result.computedAt),
        ...toRevisionDto(result),
    };
};

export const getConsolidatedResultService = async (
    eventId: string,
    projectId: string,
    formAssignmentId: string,
): Promise<ConsolidatedResultDto> => {
    const event = await requireEvent(eventId);
    const assignment = await Repo.findAssignmentById(formAssignmentId);
    if (!assignment || String(assignment.eventId) !== eventId || String(assignment.projectId) !== projectId) {
        throw new NotFoundError("Vínculo formulário × projeto não encontrado neste evento.");
    }

    const [forms, evaluations] = await Promise.all([
        Repo.findFormsForConsolidation([String(assignment.formId)]),
        Repo.findCompletedEvaluationsByAssignments([formAssignmentId]),
    ]);
    const form = forms[0];
    const data = { event, forms: new Map(forms.map((item) => [String(item._id), item])), evaluations };

    const { maxScore, consolidation } = computeAssignment(data, assignment);
    const rowById = new Map(evaluations.map((row) => [String(row._id), row]));
    const ungradedRows = evaluations.filter((row) => typeof row.finalPercentage !== "number");
    const names = await Repo.findEvaluatorNames(
        Array.from(new Set(evaluations.map(memberEvaluatorIdOf).filter((id): id is string => id !== null))),
    );
    const nameOf = (row: CompletedEvaluationRow | undefined, key: string) =>
        (row && externalEvaluatorNameOf(row)) ?? names.get(key) ?? null;

    const entries: ConsolidatedEntryDto[] = consolidation.entries.map((entry) => {
        const row = rowById.get(entry.evaluationId);
        return {
            evaluationId: entry.evaluationId,
            evaluatorId: entry.evaluatorId,
            evaluatorName: nameOf(row, entry.evaluatorId),
            isExternal: !!row && isExternalEvaluation(row),
            isInvited: !!row && isInvitedAccountEvaluation(row),
            grade: entry.grade,
            percentage: entry.percentage,
            deviation: entry.deviation,
            weight: entry.weight,
            outlier: entry.outlier,
            discarded: entry.discarded,
            discardReason: entry.discarded ? row?.discardReason ?? null : null,
            discardedAt: entry.discarded ? iso(row?.discardedAt) : null,
            generalFeedback: row?.generalFeedback?.trim() ? row.generalFeedback : null,
            publicFeedbackHidden: !!row?.publicFeedbackHiddenAt,
            submittedAt: iso(row?.submittedAt ?? row?.updatedAt),
        };
    });

    return {
        contextType: "event",
        formAssignmentId,
        formId: String(assignment.formId),
        formTitle: form?.title ?? null,
        projectId,
        gradeMode: resolveGradeMode((form?.settings ?? null) as Parameters<typeof resolveGradeMode>[0]),
        maxScore,
        finalGrade: consolidation.score,
        finalPercentage: consolidation.percentage,
        method: event.method,
        effectiveMethod: consolidation.effectiveMethod,
        weightsFallback: consolidation.weightsFallback,
        evaluationsConsidered: consolidation.considered,
        expectedEvaluators: assignment.gradedEvaluators?.length ?? 0,
        evaluationsDiscarded: consolidation.discarded,
        outlierThresholdPoints: event.outlierThresholdPoints,
        outliers: entries.filter((entry) => entry.outlier),
        entries,
        ungradedEntries: ungradedRows.map((row) => ({
            evaluationId: String(row._id),
            evaluatorId: evaluatorKeyOf(row),
            evaluatorName: nameOf(row, evaluatorKeyOf(row)),
            isExternal: isExternalEvaluation(row),
            isInvited: isInvitedAccountEvaluation(row),
            grade: null,
            percentage: null,
            deviation: null,
            weight: 1,
            outlier: false,
            discarded: false,
            discardReason: null,
            discardedAt: null,
            generalFeedback: row.generalFeedback?.trim() ? row.generalFeedback : null,
            publicFeedbackHidden: !!row.publicFeedbackHiddenAt,
            submittedAt: iso(row.submittedAt ?? row.updatedAt),
        })),
        computedAt: new Date().toISOString(),
    };
};

export const ConsolidationService = {
    markResultStale,
    refreshEventResultScale,
    recomputeProjectResult,
    recomputeEventResults,
    freezeEventResults,
    runProjectResultsSweep,
    getEventResultsService,
    getProjectResultService,
    getConsolidatedResultService,
};

/** Membro do evento que já concluiu avaliação neste projeto (base para o avaliador ver o resultado). */
export const hasMemberCompletedProjectService = async (event: AcademicEvent, uid: string, projectId: string): Promise<boolean> => {
    const isMember = event.members?.some((member) => member.uid === uid) ?? false;
    if (!isMember) return false;
    const evaluatorId = await resolveUserObjectId(uid);
    return evaluatorId ? EvaluationsRepository.hasCompletedOnProject(event.id, projectId, String(evaluatorId)) : false;
};
