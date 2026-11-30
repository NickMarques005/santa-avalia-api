/** Peças da agregação que servem a evento e apresentação (as consultas que não dependem da origem). */
import { Types } from "mongoose";
import type { FilterQuery } from "mongoose";
import { evaluatorKeyOf } from "@domains/evaluations/utils/evaluatorIdentity.helper";
import { EvaluationModel } from "@domains/evaluations/models/evaluation.model";
import { FormModel } from "@domains/forms/models/form.model";
import { DisciplineModel } from "@domains/disciplines/models/discipline.model";
import { findEvaluatorNames } from "@domains/evaluations/repositories/projectResult.repository";
import { resolveGradeMode, resolveMaxScore } from "@domains/evaluations/utils/scoring/gradeMode.helper";
import type { IFormSection } from "@domains/forms/models/form.model.types";
import type { IEvaluation, IEvaluationAnswer } from "@domains/evaluations/models/evaluation.model.types";
import { ReportContext, ReportDocument } from "@domains/reports/models/report.model.types";
import { NotFoundError } from "@utils/errors";
import { ReportSection } from "../documents/reportDocument.types";
import { DisciplineRef, FormReference, makeEvaluatorLabeler, mean, resolveFormReference } from "../helpers/reportStats.helper";
import { buildEvaluationReportSections } from "../blocks/shared/evaluationReport.builder";
import { EffectiveEvaluationRow, validEvaluationsByProject } from "../blocks/shared/reportBlocks.shared";
import { CriteriaForm } from "../blocks/shared/projectsScope.blocks";
import { averageSectionScores } from "../blocks/shared/sectionAverages.helper";
import { toEvaluationTimerView } from "@domains/evaluations/utils/evaluationTimer.helper";
import type { IEvaluationTimer } from "@domains/evaluations/models/evaluation.model.types";

export const oid = (id: unknown) => new Types.ObjectId(String(id));

/** Tempo que o cronômetro marcou (avaliação enviada = cronômetro parado); `null` = nunca foi usado. */
export const timedElapsedMs = (timer: IEvaluationTimer | null | undefined): number | null => {
    const view = toEvaluationTimerView(timer);
    return view && view.elapsedMs > 0 ? view.elapsedMs : null;
};

/** Disciplinas da origem (`eventId` ou `presentationId`), em ordem alfabética. */
export const loadDisciplineRefs = async (originKey: "eventId" | "presentationId", originId: string): Promise<DisciplineRef[]> => {
    const disciplines = await DisciplineModel.find({ [originKey]: originId, isDeleted: false }).select("name").lean().exec();
    return disciplines
        .map((discipline) => ({ id: String(discipline._id), name: String(discipline.name) }))
        .sort((a, b) => a.name.localeCompare(b.name, "pt-BR", { sensitivity: "base" }));
};

export const namesAsNullable = (names: Map<string, string>): Map<string, string | null> => new Map(Array.from(names.entries()).map(([id, name]) => [id, name ?? null]));

export const referencesOf = (forms: { _id: Types.ObjectId; title?: string; settings?: unknown }[]): Map<string, FormReference> =>
    new Map(forms.map((form) => [String(form._id), resolveFormReference(form)]));

/** `report.blocks` ausente = relatório antigo, que leva todos os blocos. */
export const wantsBlock = (report: ReportDocument, id: string): boolean => report.blocks === undefined || report.blocks === null || report.blocks.includes(id);

/**
 * Aproveitamento médio por critério (seção) de cada projeto, por formulário — sobre as mesmas avaliações que entram na
 * nota. Só formulários com nota calculada têm critérios; o resto fica de fora.
 */
export const loadCriteriaForms = async (completedRows: EffectiveEvaluationRow[]): Promise<CriteriaForm[]> => {
    const valid = Array.from(validEvaluationsByProject(completedRows).values()).flat();
    if (valid.length === 0) return [];

    const docs = await EvaluationModel.find({ _id: { $in: valid.map((row) => oid(row.id)) } }).select("projectId formId answers").lean().exec();
    const formIds = Array.from(new Set(docs.map((doc) => String(doc.formId))));
    const formDocs = await FormModel.find({ _id: { $in: formIds.map(oid) } }).select("title sections settings.evaluation scoring.maxScore").lean().exec();

    const result: CriteriaForm[] = [];
    for (const form of formDocs) {
        const settings = (form.settings ?? null) as Parameters<typeof resolveGradeMode>[0];
        if (resolveGradeMode(settings) !== "calculated") continue;
        const maxScore = resolveMaxScore({ settings, scoring: (form as { scoring?: { maxScore?: number | null } }).scoring ?? null });
        const sections = (form.sections ?? []) as unknown as IFormSection[];

        const answersByProject = new Map<string, IEvaluationAnswer[][]>();
        for (const doc of docs.filter((candidate) => String(candidate.formId) === String(form._id))) {
            const list = answersByProject.get(String(doc.projectId)) ?? [];
            list.push((doc.answers ?? []) as unknown as IEvaluationAnswer[]);
            answersByProject.set(String(doc.projectId), list);
        }

        const percentByProject = new Map<string, Map<string, number>>();
        const titles = new Map<string, string>();
        for (const [projectId, answers] of answersByProject) {
            const averages = averageSectionScores(sections, answers, maxScore);
            if (averages.length === 0) continue;
            percentByProject.set(projectId, new Map(averages.map((average) => [average.sectionId, average.percentAverage])));
            for (const average of averages) titles.set(average.sectionId, average.title);
        }

        const order = new Map(sections.map((section) => [section.id, section.order]));
        result.push({
            formId: String(form._id),
            formTitle: form.title ?? null,
            criteria: Array.from(titles, ([id, title]) => ({ id, title })).sort((a, b) => (order.get(a.id) ?? 0) - (order.get(b.id) ?? 0)),
            percentByProject,
        });
    }
    return result.sort((a, b) => String(a.formTitle).localeCompare(String(b.formTitle), "pt-BR", { sensitivity: "base" }));
};


/** O que o relatório de avaliação precisa saber da origem — o resto é igual no evento e na apresentação. */
export interface EvaluationOriginInfo {
    context: ReportContext;
    originName: string;
    anonymous: boolean;
    projectName: string | null;
    /** Avaliações do mesmo grupo (vínculo no evento; projeto × formulário na apresentação) para a comparação. */
    peersFilter: FilterQuery<IEvaluation>;
    /** Tempo sugerido do cronômetro (minutos); `null` = não definido. */
    timerLimitMinutes: number | null;
}

export const aggregateEvaluationReport = async (
    report: ReportDocument,
    resolveOrigin: (evaluation: IEvaluation) => Promise<EvaluationOriginInfo>,
): Promise<ReportSection[]> => {
    const evaluation = await EvaluationModel.findById(report.filters.evaluationId).lean().exec();
    if (!evaluation) throw new NotFoundError("Avaliação não encontrada.");

    const [origin, form, names] = await Promise.all([
        resolveOrigin(evaluation as unknown as IEvaluation),
        FormModel.findById(evaluation.formId).select("title sections settings.evaluation scoring.maxScore").lean().exec(),
        findEvaluatorNames([evaluatorKeyOf(evaluation)]),
    ]);
    const label = makeEvaluatorLabeler([evaluatorKeyOf(evaluation)], origin.anonymous, namesAsNullable(names))(evaluatorKeyOf(evaluation));

    const settings = (form?.settings ?? null) as Parameters<typeof resolveGradeMode>[0];
    const maxScore = resolveMaxScore({ settings, scoring: (form as { scoring?: { maxScore?: number | null } } | null)?.scoring ?? null });
    const elapsedMs = timedElapsedMs((evaluation as { timer?: IEvaluationTimer | null }).timer);

    // Comparação com o grupo: avaliações VÁLIDAS (a descartada não conta — mesma regra da nota).
    const peers = await EvaluationModel.find({ ...origin.peersFilter, status: "completed", discarded: { $ne: true }, finalGrade: { $ne: null } })
        .select("finalGrade finalPercentage")
        .lean()
        .exec();

    return buildEvaluationReportSections(
        {
            context: origin.context,
            originName: origin.originName,
            projectName: origin.projectName ?? "Projeto removido",
            evaluatorLabel: label,
            anonymous: origin.anonymous,
            formTitle: form?.title ?? null,
            status: evaluation.status,
            startedLate: evaluation.startedLate === true,
            discarded: evaluation.discarded === true,
            gradeMode: resolveGradeMode(settings),
            gradeSource: evaluation.gradeSource ?? null,
            maxScore,
            finalGrade: evaluation.finalGrade ?? null,
            finalPercentage: evaluation.finalPercentage ?? null,
            submittedAt: evaluation.status === "completed" && (evaluation.submittedAt ?? evaluation.updatedAt) ? new Date((evaluation.submittedAt ?? evaluation.updatedAt) as Date).toISOString() : null,
            generalFeedback: evaluation.generalFeedback?.trim() ? evaluation.generalFeedback : null,
            sections: (form?.sections ?? []) as unknown as IFormSection[],
            answers: (evaluation.answers ?? []) as unknown as IEvaluationAnswer[],
            groupComparison:
                peers.length > 1
                    ? {
                          count: peers.length,
                          averageGrade: mean(peers.map((peer) => peer.finalGrade as number)),
                          averagePercentage: mean(peers.map((peer) => (peer.finalPercentage ?? 0) as number)),
                      }
                    : null,
            time: {
                limitMinutes: origin.timerLimitMinutes,
                records:
                    elapsedMs === null
                        ? []
                        : [{ projectId: String(evaluation.projectId), projectName: origin.projectName ?? "", evaluatorLabel: label, formTitle: form?.title ?? "", elapsedMs }],
            },
        },
        report.blocks,
    );
};
