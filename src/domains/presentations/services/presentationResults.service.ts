import ExcelJS from "exceljs";
import { Types } from "mongoose";
import { ForbiddenError } from "@utils/errors";
import { EvaluationModel } from "@domains/evaluations/models/evaluation.model";
import { FormModel } from "@domains/forms/models/form.model";
import { UserModel } from "@domains/users/models/user.model";
import { PresentationProjectModel } from "../models/presentation-project.model";
import { PresentationProjectRepository } from "../repositories/presentation-project.repository";
import { loadPresentationForActor } from "../helpers/presentationAccess.helper";
import {
  computePresentationResults,
  formNoteOf,
  formSharesOf,
  formWeightsOf,
  outOfRankingReason,
  passedOf,
  percentageToScale,
  situationOf as situationLabelOf,
} from "../helpers/presentationResults.helper";
import { gradeScaleOf } from "../helpers/presentationFormGrades.helper";
import { formPairKey, listOpenFormPairs } from "../helpers/presentationOpenForms.helper";
import type { IPresentationSettings } from "@app-types/models/presentation.model.types";
import {
  evaluatorKeyOf,
  externalEvaluatorNameOf,
  isExternalEvaluation,
  memberEvaluatorIdOf,
} from "@domains/evaluations/utils/evaluatorIdentity.helper";

export type PresentationResultsScope = "ranking" | "all" | "projects";
export const PRESENTATION_RESULTS_SCOPES: readonly PresentationResultsScope[] = ["ranking", "all", "projects"];

/** Lê tudo de uma vez (poucos projetos/avaliações por apresentação) e calcula o ranking. Fonte única da nota: Resultados, planilha e relatórios. */
type ResultsSettings = IPresentationSettings | null | undefined;

export const loadPresentationResults = async (presentationId: string, settings: ResultsSettings) => {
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
    UserModel.find({ _id: { $in: evaluatorIds } }).select("name avatar").lean().exec(),
  ]);
  const formTitle = new Map(forms.map((f) => [String(f._id), f.title as string]));
  const evaluatorName = new Map(evaluators.map((u) => [String(u._id), u.name as string]));
  const evaluatorAvatar = new Map(evaluators.map((u) => [String(u._id), (u.avatar as string | null | undefined) ?? null]));
  const projectName = new Map(projects.map((p) => [String(p._id), p.name as string]));
  const projectImage = new Map(projects.map((p) => [String(p._id), p.image?.url ?? null]));

  const ranking = computePresentationResults(
    projects.map((p) => ({ id: String(p._id), name: p.name, formIds: (p.formIds ?? []).map(String) })),
    evaluations.map((e) => ({
      projectId: String(e.projectId),
      formId: String(e.formId),
      status: e.status,
      finalPercentage: e.finalPercentage ?? null,
    })),
    formWeightsOf(settings),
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
    // Externo não tem conta nem avatar: o front mostra o ícone padrão.
    evaluatorAvatar: isExternalEvaluation(e) ? null : (evaluatorAvatar.get(String(e.evaluatorId)) ?? null),
    isExternal: isExternalEvaluation(e),
    status: e.status,
    grade: e.status === "completed" && typeof e.finalPercentage === "number" ? percentageToScale(e.finalPercentage, maxGrade) : null,
    generalFeedback: e.status === "completed" ? (e.generalFeedback ?? null) : null,
    submittedAt: e.submittedAt ? new Date(e.submittedAt).toISOString() : null,
  }));

  // Vínculo aberto que ninguém pegou ainda espera UMA avaliação: soma 1 ao total do form e do projeto.
  const openPairs = new Set(listOpenFormPairs(projects, evaluations).map((pair) => formPairKey(pair.projectId, pair.formId)));
  // Quem enviou avaliação do projeto (distintos) e quantos deles são externos — a linha do ranking mostra os dois.
  const evaluatorsOf = (projectId: string) => {
    const sent = rows.filter((row) => row.projectId === projectId && row.status === "completed");
    return {
      evaluatorCount: new Set(sent.map((row) => row.evaluatorId)).size,
      externalEvaluatorCount: new Set(sent.filter((row) => row.isExternal).map((row) => row.evaluatorId)).size,
    };
  };
  return {
    projects: ranking.map((project) => {
      const forms = project.forms.map((form) => {
        const open = openPairs.has(formPairKey(project.projectId, form.formId)) ? 1 : 0;
        return { ...form, title: formTitle.get(form.formId) ?? "Formulário", totalCount: form.totalCount + open };
      });
      const openCount = forms.reduce((sum, form, index) => sum + (form.totalCount - project.forms[index].totalCount), 0);
      return {
        ...project,
        image: projectImage.get(project.projectId) ?? null,
        totalCount: project.totalCount + openCount,
        // Vínculo aberto ainda esperando avaliador: o projeto ainda pode apresentar
        noShow: project.noShow && openCount === 0,
        forms,
        ...evaluatorsOf(project.projectId),
      };
    }),
    evaluations: rows,
    /** Documentos dos projetos (disciplinas, integrantes, quem avalia cada form) — o relatório usa sem consultar de novo. */
    projectDocs: projects,
  };
};

/**
 * Resultado: quem gerencia vê a qualquer momento (parcial durante a apresentação) e com cada avaliação;
 * o participante vê o ranking só depois de encerrada, e das avaliações só as próprias.
 */
export const getPresentationResultsService = async (
  uid: string,
  presentationId: string,
  /**
   * Com paginação: `ranking` = só os projetos COM nota (pela posição); `all` = todos, o ranking primeiro e logo depois
   * os sem nota. A página corta a lista inteira: com 5 no ranking, 3 fora e limit 6, vêm os 5 + 1.
   * `projects` = todos em ordem alfabética, sem relação com o ranking ("Projetos que participaram").
   * Sem paginação: tudo (detalhe da avaliação).
   */
  paging?: { page: number; limit: number; scope: PresentationResultsScope },
) => {
  const { doc, userId, canManage } = await loadPresentationForActor(uid, presentationId, "view");
  if (doc.status === "draft") throw new ForbiddenError("A apresentação ainda não começou.");
  if (!canManage && doc.status !== "finished") {
    throw new ForbiddenError("O resultado fica disponível quando a apresentação for encerrada.");
  }
  const results = await loadPresentationResults(presentationId, doc.settings);
  const { maxGrade, passingGrade } = gradeScaleOf(doc.settings);
  const allProjects = results.projects.map((p) => ({ ...p, passed: passedOf(p.grade, passingGrade) }));
  const evaluations = canManage ? results.evaluations : results.evaluations.filter((e) => e.evaluatorId === userId);

  // O ranking já vem ordenado pela posição, com os sem nota no fim.
  const graded = allProjects.filter((p) => p.grade !== null);
  const summary = {
    average: graded.length ? Math.round((graded.reduce((sum, p) => sum + (p.grade ?? 0), 0) / graded.length) * 100) / 100 : null,
    submitted: allProjects.reduce((sum, p) => sum + p.submittedCount, 0),
    total: allProjects.reduce((sum, p) => sum + p.totalCount, 0),
    gradedCount: graded.length,
    ungradedCount: allProjects.length - graded.length,
    // Pela nota de corte; null = sem corte.
    passedCount: passingGrade === null ? null : graded.filter((p) => p.passed).length,
    // Nenhuma avaliação enviada (≠ sem nota: enviada sem pergunta pontuada também fica sem nota).
    unevaluatedCount: allProjects.filter((p) => p.submittedCount === 0).length,
  };
  // Pódio (1º–3º, empates incluídos) fora da paginação: a página de resultados mostra em qualquer página.
  const podium = graded
    .filter((p) => p.position !== null && p.position <= 3)
    .map((p) => ({
      projectId: p.projectId,
      projectName: p.name,
      projectImage: p.image,
      rank: p.position as number,
      tied: graded.filter((other) => other.position === p.position).length > 1,
      score: p.grade as number,
    }));
  const base = {
    status: doc.status,
    maxGrade,
    passingGrade,
    weighted: !!formWeightsOf(doc.settings),
    isPartial: doc.status !== "finished",
    finishedAt: doc.finishedAt ? new Date(doc.finishedAt).toISOString() : null,
    summary,
    podium,
  };

  if (!paging) return { results: { ...base, projects: allProjects, evaluations } };

  const { page, limit, scope } = paging;
  const listed =
    scope === "ranking"
      ? graded
      : scope === "projects"
        ? [...allProjects].sort((a, b) => a.name.localeCompare(b.name, "pt-BR"))
        : allProjects;
  const pageProjects = listed.slice((page - 1) * limit, page * limit);
  const pageIds = new Set(pageProjects.map((p) => p.projectId));
  return {
    results: { ...base, projects: pageProjects, evaluations: evaluations.filter((e) => pageIds.has(e.projectId)) },
    meta: { page, limit, total: listed.length, totalPages: Math.max(1, Math.ceil(listed.length / limit)) },
  };
};

/** No encerramento: grava a nota final de cada projeto (`totalGrade`) — o resultado fica congelado no projeto. */
export const persistPresentationGrades = async (presentationId: string, settings: ResultsSettings): Promise<void> => {
  const { projects } = await loadPresentationResults(presentationId, settings);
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

const GRADE_FMT = "0.00";
const PERCENT_FMT = "0.0%";
const DATE_FMT = "dd/mm/yyyy hh:mm";
const HEADER_FILL: ExcelJS.Fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFF3F4F6" } };

interface SheetColumn {
  header: string;
  key: string;
  width: number;
  numFmt?: string;
  wrap?: boolean;
}

type SheetRow = Record<string, ExcelJS.CellValue | undefined>;

/**
 * Aba com uma tabela do Excel (listras, filtro/ordenação no cabeçalho, nome para fórmulas). O `addTable` ignora o
 * estilo de coluna, então formato e quebra de linha vão célula a célula. Sem linhas, a tabela vazia corromperia o
 * arquivo: fica só o cabeçalho.
 */
const addTableSheet = (workbook: ExcelJS.Workbook, title: string, tableName: string, columns: SheetColumn[], rows: SheetRow[]) => {
  const sheet = workbook.addWorksheet(title, { views: [{ state: "frozen", ySplit: 1 }] });
  if (rows.length === 0) {
    const header = sheet.addRow(columns.map((column) => column.header));
    header.font = { bold: true };
    header.fill = HEADER_FILL;
  } else {
    sheet.addTable({
      name: tableName,
      ref: "A1",
      headerRow: true,
      style: { theme: "TableStyleMedium3", showRowStripes: true },
      columns: columns.map((column) => ({ name: column.header, filterButton: true })),
      rows: rows.map((row) => columns.map((column) => row[column.key] ?? null)),
    });
  }
  columns.forEach((column, index) => {
    const sheetColumn = sheet.getColumn(index + 1);
    sheetColumn.width = column.width;
    if (!column.numFmt && !column.wrap) return;
    sheetColumn.eachCell({ includeEmpty: false }, (cell, rowNumber) => {
      if (rowNumber === 1) return;
      if (column.numFmt) cell.numFmt = column.numFmt;
      if (column.wrap) cell.alignment = { wrapText: true, vertical: "top" };
    });
  });
  sheet.getRow(1).alignment = { vertical: "middle", wrapText: true };
  return sheet;
};

/**
 * Planilha do resultado (só quem gerencia), em 4 abas:
 *  - Resumo: escala, nota de corte, regra de cálculo (média simples × peso por formulário) e os totais;
 *  - Ranking (tabela): uma linha por projeto, com a nota final e o motivo de quem ficou fora;
 *  - Notas por formulário (tabela): uma linha por projeto × formulário, com a participação de cada form na nota e os
 *    pontos que ele soma; a coluna "Nota final do projeto" repete a nota em cada linha (soma dos pontos do projeto),
 *    então ordenar ou filtrar não desmonta a conta;
 *  - Avaliações (tabela): uma linha por avaliação, na ordem do ranking.
 */
export const buildPresentationResultsXlsx = async (uid: string, presentationId: string) => {
  const { doc, canManage } = await loadPresentationForActor(uid, presentationId, "view");
  if (!canManage) throw new ForbiddenError("Só quem gerencia a apresentação pode exportar o resultado.");
  if (doc.status === "draft") throw new ForbiddenError("A apresentação ainda não começou.");
  const { projects, evaluations } = await loadPresentationResults(presentationId, doc.settings);
  const { maxGrade, passingGrade } = gradeScaleOf(doc.settings);
  const weights = formWeightsOf(doc.settings);
  const scale = `(0–${maxGrade})`;
  const situationOf = (grade: number | null) => situationLabelOf(grade, passingGrade);
  const sharesByProject = new Map(projects.map((p) => [p.projectId, formSharesOf(p.forms, weights)]));

  const workbook = new ExcelJS.Workbook();
  workbook.creator = "Santa Avalia";
  workbook.created = new Date();

  // ---- Resumo (item × valor: não vira tabela) ----
  const graded = projects.filter((p) => p.grade !== null);
  const submitted = projects.reduce((sum, p) => sum + p.submittedCount, 0);
  const expected = projects.reduce((sum, p) => sum + p.totalCount, 0);
  const average = graded.length
    ? Math.round((graded.reduce((sum, p) => sum + (p.grade ?? 0), 0) / graded.length) * 100) / 100
    : null;
  const summary = workbook.addWorksheet("Resumo", { views: [{ state: "frozen", ySplit: 1 }] });
  summary.columns = [
    { header: "Item", key: "label", width: 34 },
    { header: "Valor", key: "value", width: 80 },
  ];
  const summaryRows: { label: string; value: ExcelJS.CellValue; numFmt?: string }[] = [
    { label: "Apresentação", value: doc.name },
    {
      label: "Situação",
      value:
        doc.status === "finished"
          ? `Encerrada${doc.finishedAt ? ` em ${new Date(doc.finishedAt).toLocaleDateString("pt-BR")}` : ""} (resultado final)`
          : "Em andamento (resultado parcial)",
    },
    { label: "Escala das notas", value: `0 a ${maxGrade}` },
    { label: "Nota de corte", value: passingGrade ?? "Sem nota de corte", numFmt: GRADE_FMT },
    {
      label: "Nota do projeto",
      value: weights
        ? "Peso por formulário ligado: cada formulário pesa o que foi definido; formulário sem nota sai da conta e os outros se ajustam."
        : "Peso por formulário desligado: média simples entre os formulários com nota.",
    },
    { label: "Nota de cada formulário", value: "Média das avaliações enviadas com nota, na escala da apresentação." },
    { label: "Média geral (projetos com nota)", value: average ?? "—", numFmt: GRADE_FMT },
    { label: "Projetos", value: projects.length },
    { label: "Projetos no ranking (com nota)", value: graded.length },
    { label: "Projetos fora do ranking", value: projects.length - graded.length },
    ...(passingGrade !== null
      ? [{ label: "Aprovados", value: graded.filter((p) => passedOf(p.grade, passingGrade)).length }]
      : []),
    { label: "Avaliações enviadas", value: `${submitted} de ${expected}` },
    { label: "Exportado em", value: new Date(), numFmt: DATE_FMT },
  ];
  for (const { label, value, numFmt } of summaryRows) {
    const row = summary.addRow({ label, value });
    row.getCell("label").font = { bold: true };
    row.getCell("value").alignment = { horizontal: "left", vertical: "top", wrapText: true };
    if (numFmt) row.getCell("value").numFmt = numFmt;
  }
  summary.getRow(1).font = { bold: true };
  summary.getRow(1).fill = HEADER_FILL;

  // ---- Ranking ----
  addTableSheet(
    workbook,
    "Ranking",
    "Ranking",
    [
      { header: "Posição", key: "position", width: 11 },
      { header: "Projeto", key: "name", width: 38 },
      { header: `Nota final ${scale}`, key: "grade", width: 16, numFmt: GRADE_FMT },
      { header: "Cálculo", key: "method", width: 16 },
      { header: "Formulários com nota", key: "forms", width: 21 },
      { header: "Avaliações enviadas", key: "submitted", width: 20 },
      { header: "Avaliadores", key: "evaluators", width: 14 },
      ...(passingGrade !== null ? [{ header: `Situação (corte ${passingGrade})`, key: "situation", width: 19 }] : []),
      { header: "Observação", key: "note", width: 48 },
    ],
    projects.map((project) => {
      const { weighted, shares } = sharesByProject.get(project.projectId)!;
      return {
        position: project.position,
        name: project.name,
        grade: project.grade,
        method: project.grade === null ? "—" : weighted ? "Ponderada" : "Média simples",
        forms: `${shares.size} de ${project.forms.length}`,
        submitted: `${project.submittedCount} de ${project.totalCount}`,
        evaluators: project.evaluatorCount,
        situation: situationOf(project.grade),
        note: outOfRankingReason(project) ?? "",
      };
    }),
  );

  // ---- Notas por formulário ----
  addTableSheet(
    workbook,
    "Notas por formulário",
    "NotasPorFormulario",
    [
      { header: "Posição", key: "position", width: 11 },
      { header: "Projeto", key: "name", width: 34 },
      { header: "Formulário", key: "form", width: 34 },
      { header: "Avaliações enviadas", key: "submitted", width: 20 },
      { header: `Nota do formulário ${scale}`, key: "grade", width: 19, numFmt: GRADE_FMT },
      ...(weights ? [{ header: "Peso definido", key: "weight", width: 15 }] : []),
      { header: "Participação na nota", key: "share", width: 21, numFmt: PERCENT_FMT },
      { header: `Pontos na nota final ${scale}`, key: "points", width: 21, numFmt: GRADE_FMT },
      { header: `Nota final do projeto ${scale}`, key: "projectGrade", width: 22, numFmt: GRADE_FMT },
      { header: "Observação", key: "note", width: 42 },
    ],
    projects.flatMap((project) => {
      const { shares } = sharesByProject.get(project.projectId)!;
      return project.forms.map((form) => {
        const share = shares.get(form.formId);
        return {
          position: project.position,
          name: project.name,
          form: form.title,
          submitted: `${form.submittedCount} de ${form.totalCount}`,
          grade: form.grade,
          weight: weights ? (weights.get(form.formId) ?? 0) : undefined,
          share: share ?? null,
          points: share === undefined || form.grade === null ? null : Math.round(form.grade * share * 100) / 100,
          projectGrade: project.grade,
          note: formNoteOf(form, weights) || outOfRankingReason(project) || "",
        };
      });
    }),
  );

  // ---- Avaliações (na ordem do ranking, depois formulário e avaliador) ----
  const projectOrder = new Map(projects.map((p, index) => [p.projectId, index]));
  const positionOf = new Map(projects.map((p) => [p.projectId, p.position]));
  const formOrder = new Map(projects.flatMap((p) => p.forms.map((f, index) => [f.formId, index] as const)));
  const sortedEvaluations = [...evaluations].sort(
    (a, b) =>
      (projectOrder.get(a.projectId) ?? 0) - (projectOrder.get(b.projectId) ?? 0) ||
      (formOrder.get(a.formId) ?? 0) - (formOrder.get(b.formId) ?? 0) ||
      a.evaluatorName.localeCompare(b.evaluatorName, "pt-BR"),
  );
  addTableSheet(
    workbook,
    "Avaliações",
    "Avaliacoes",
    [
      { header: "Posição", key: "position", width: 11 },
      { header: "Projeto", key: "projectName", width: 34 },
      { header: "Formulário", key: "formTitle", width: 32 },
      { header: "Avaliador", key: "evaluatorName", width: 28 },
      { header: "Tipo", key: "kind", width: 11 },
      { header: "Status", key: "status", width: 20 },
      { header: `Nota da avaliação ${scale}`, key: "grade", width: 19, numFmt: GRADE_FMT },
      { header: "Enviada em", key: "submittedAt", width: 18, numFmt: DATE_FMT },
      { header: "Comentário geral", key: "generalFeedback", width: 50, wrap: true },
    ],
    sortedEvaluations.map((row) => ({
      position: positionOf.get(row.projectId) ?? null,
      projectName: row.projectName,
      formTitle: row.formTitle,
      evaluatorName: row.evaluatorName,
      kind: row.isExternal ? "Externo" : "Membro",
      status:
        row.status === "completed" && row.grade === null ? "Enviada (sem nota)" : (STATUS_LABEL[row.status] ?? row.status),
      grade: row.grade,
      submittedAt: row.submittedAt ? new Date(row.submittedAt) : null,
      generalFeedback: row.generalFeedback ?? "",
    })),
  );

  const buffer = Buffer.from(await workbook.xlsx.writeBuffer());
  const safeName = doc.name.replace(/[^\p{L}\p{N} _-]/gu, "").trim().slice(0, 60) || "apresentacao";
  return { buffer, fileName: `Resultado - ${safeName}.xlsx` };
};
