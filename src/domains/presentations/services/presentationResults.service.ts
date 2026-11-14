import ExcelJS from "exceljs";
import { Types } from "mongoose";
import { ForbiddenError } from "@utils/errors";
import { EvaluationModel } from "@domains/evaluations/models/evaluation.model";
import { FormModel } from "@domains/forms/models/form.model";
import { UserModel } from "@domains/users/models/user.model";
import { PresentationProjectModel } from "../models/presentation-project.model";
import { PresentationProjectRepository } from "../repositories/presentation-project.repository";
import { loadPresentationForActor } from "../helpers/presentationAccess.helper";
import { computePresentationResults, percentageToScale } from "../helpers/presentationResults.helper";
import { gradeScaleOf } from "../helpers/presentationFormGrades.helper";
import type { IPresentationSettings } from "@app-types/models/presentation.model.types";
import {
  evaluatorKeyOf,
  externalEvaluatorNameOf,
  isExternalEvaluation,
  memberEvaluatorIdOf,
} from "@domains/evaluations/utils/evaluatorIdentity.helper";

/** Lê tudo de uma vez (poucos projetos/avaliações por apresentação) e calcula o ranking. */
type ResultsSettings = IPresentationSettings | null | undefined;

const loadResults = async (presentationId: string, settings: ResultsSettings) => {
  const { maxGrade } = gradeScaleOf(settings);
  const [projects, evaluations] = await Promise.all([
    PresentationProjectRepository.findAllByPresentation(presentationId),
    EvaluationModel.find({ presentationId, discarded: { $ne: true } })
      .select("projectId formId evaluatorId external invite status finalPercentage generalFeedback submittedAt")
      .lean()
      .exec(),
  ]);

  const formIds = [...new Set(projects.flatMap((p) => (p.formIds ?? []).map(String)))];
  // Avaliador externo (magic link) não é User: o nome vem do próprio registro. A média já o inclui.
  const evaluatorIds = [...new Set(evaluations.map(memberEvaluatorIdOf).filter((id): id is string => id !== null))];
  const [forms, evaluators] = await Promise.all([
    FormModel.find({ _id: { $in: formIds } }).select("title").lean().exec(),
    UserModel.find({ _id: { $in: evaluatorIds } }).select("name").lean().exec(),
  ]);
  const formTitle = new Map(forms.map((f) => [String(f._id), f.title as string]));
  const evaluatorName = new Map(evaluators.map((u) => [String(u._id), u.name as string]));
  const projectName = new Map(projects.map((p) => [String(p._id), p.name as string]));

  const ranking = computePresentationResults(
    projects.map((p) => ({ id: String(p._id), name: p.name, formIds: (p.formIds ?? []).map(String) })),
    evaluations.map((e) => ({
      projectId: String(e.projectId),
      formId: String(e.formId),
      status: e.status,
      finalPercentage: e.finalPercentage ?? null,
    })),
    weightsMap(settings),
    maxGrade,
  );

  const rows = evaluations.map((e) => ({
    id: String(e._id),
    projectId: String(e.projectId),
    projectName: projectName.get(String(e.projectId)) ?? "Projeto",
    formId: String(e.formId),
    formTitle: formTitle.get(String(e.formId)) ?? "Formulário",
    evaluatorId: evaluatorKeyOf(e),
    evaluatorName: externalEvaluatorNameOf(e) ?? evaluatorName.get(String(e.evaluatorId)) ?? "Avaliador",
    isExternal: isExternalEvaluation(e),
    status: e.status,
    grade: e.status === "completed" && typeof e.finalPercentage === "number" ? percentageToScale(e.finalPercentage, maxGrade) : null,
    generalFeedback: e.status === "completed" ? (e.generalFeedback ?? null) : null,
    submittedAt: e.submittedAt ? new Date(e.submittedAt).toISOString() : null,
  }));

  return {
    projects: ranking.map((project) => ({
      ...project,
      forms: project.forms.map((form) => ({ ...form, title: formTitle.get(form.formId) ?? "Formulário" })),
    })),
    evaluations: rows,
  };
};

const weightsMap = (settings: ResultsSettings) => {
  const weights = settings?.grading?.formWeights;
  return weights?.length ? new Map(weights.map((w) => [String(w.formId), w.weight])) : null;
};

/** Situação pela nota de corte (null = sem corte ou sem nota). */
const passedOf = (grade: number | null, passingGrade: number | null) =>
  passingGrade === null || grade === null ? null : grade >= passingGrade;

/**
 * Resultado: quem gerencia vê a qualquer momento (parcial durante a apresentação) e com cada avaliação;
 * o participante vê o ranking só depois de encerrada, e das avaliações só as próprias.
 */
export const getPresentationResultsService = async (uid: string, presentationId: string) => {
  const { doc, userId, canManage } = await loadPresentationForActor(uid, presentationId, "view");
  if (doc.status === "draft") throw new ForbiddenError("A apresentação ainda não começou.");
  if (!canManage && doc.status !== "finished") {
    throw new ForbiddenError("O resultado fica disponível quando a apresentação for encerrada.");
  }
  const results = await loadResults(presentationId, doc.settings);
  const { maxGrade, passingGrade } = gradeScaleOf(doc.settings);
  return {
    status: doc.status,
    maxGrade,
    passingGrade,
    weighted: !!weightsMap(doc.settings),
    isPartial: doc.status !== "finished",
    finishedAt: doc.finishedAt ? new Date(doc.finishedAt).toISOString() : null,
    projects: results.projects.map((p) => ({ ...p, passed: passedOf(p.grade, passingGrade) })),
    evaluations: canManage ? results.evaluations : results.evaluations.filter((e) => e.evaluatorId === userId),
  };
};

/** No encerramento: grava a nota final de cada projeto (`totalGrade`) — o resultado fica congelado no projeto. */
export const persistPresentationGrades = async (presentationId: string, settings: ResultsSettings): Promise<void> => {
  const { projects } = await loadResults(presentationId, settings);
  if (projects.length === 0) return;
  await PresentationProjectModel.bulkWrite(
    projects.map((project) => ({
      updateOne: {
        filter: { _id: new Types.ObjectId(project.projectId) },
        update: { $set: { totalGrade: project.grade } },
      },
    })),
  );
};

const STATUS_LABEL: Record<string, string> = {
  completed: "Enviada",
  in_progress: "Em andamento",
  available: "Pendente",
  scheduled: "Pendente",
};

/** Planilha do resultado (só quem gerencia): aba "Ranking" e aba "Avaliações". */
export const buildPresentationResultsXlsx = async (uid: string, presentationId: string) => {
  const { doc, canManage } = await loadPresentationForActor(uid, presentationId, "view");
  if (!canManage) throw new ForbiddenError("Só quem gerencia a apresentação pode exportar o resultado.");
  if (doc.status === "draft") throw new ForbiddenError("A apresentação ainda não começou.");
  const { projects, evaluations } = await loadResults(presentationId, doc.settings);
  const { maxGrade, passingGrade } = gradeScaleOf(doc.settings);
  const scaleLabel = `(0–${maxGrade})`;

  const workbook = new ExcelJS.Workbook();
  workbook.creator = "Santa Avalia";
  workbook.created = new Date();

  const formColumns = [...new Map(projects.flatMap((p) => p.forms.map((f) => [f.formId, f.title] as const))).entries()];
  const ranking = workbook.addWorksheet("Ranking");
  ranking.columns = [
    { header: "Posição", key: "position", width: 10 },
    { header: "Projeto", key: "name", width: 36 },
    { header: `Nota ${scaleLabel}`, key: "grade", width: 14 },
    ...formColumns.map(([formId, title]) => ({ header: `${title} ${scaleLabel}`, key: `form_${formId}`, width: 22 })),
    { header: "Avaliações enviadas", key: "submitted", width: 20 },
    ...(passingGrade !== null ? [{ header: `Situação (corte ${passingGrade})`, key: "situation", width: 20 }] : []),
  ];
  for (const project of projects) {
    ranking.addRow({
      position: project.position ?? "—",
      name: project.name,
      grade: project.grade ?? "Sem nota",
      ...Object.fromEntries(project.forms.map((f) => [`form_${f.formId}`, f.grade ?? "—"])),
      submitted: `${project.submittedCount}/${project.totalCount}`,
      situation: { true: "Aprovado", false: "Reprovado", null: "Sem nota" }[String(passedOf(project.grade, passingGrade))],
    });
  }

  const detail = workbook.addWorksheet("Avaliações");
  detail.columns = [
    { header: "Projeto", key: "projectName", width: 32 },
    { header: "Formulário", key: "formTitle", width: 30 },
    { header: "Avaliador", key: "evaluatorName", width: 28 },
    { header: "Status", key: "status", width: 14 },
    { header: `Nota ${scaleLabel}`, key: "grade", width: 14 },
    { header: "Enviada em", key: "submittedAt", width: 20 },
    { header: "Comentário geral", key: "generalFeedback", width: 50 },
  ];
  for (const row of evaluations) {
    detail.addRow({
      ...row,
      status: STATUS_LABEL[row.status] ?? row.status,
      grade: row.grade ?? "—",
      submittedAt: row.submittedAt ? new Date(row.submittedAt) : "—",
      generalFeedback: row.generalFeedback ?? "",
    });
  }

  for (const sheet of [ranking, detail]) {
    sheet.getRow(1).font = { bold: true };
    sheet.views = [{ state: "frozen", ySplit: 1 }];
  }
  detail.getColumn("submittedAt").numFmt = "dd/mm/yyyy hh:mm";

  const buffer = Buffer.from(await workbook.xlsx.writeBuffer());
  const safeName = doc.name.replace(/[^\p{L}\p{N} _-]/gu, "").trim().slice(0, 60) || "apresentacao";
  return { buffer, fileName: `Resultado - ${safeName}.xlsx` };
};
