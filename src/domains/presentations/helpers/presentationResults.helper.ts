import type { IPresentationSettings } from "@domains/presentations/models/presentation.model.types";

/**
 * Resultado da apresentação — função PURA (sem Mongo), fácil de testar.
 *
 * Regra (simples de explicar numa banca):
 *  - cada avaliação enviada vale a sua porcentagem do formulário convertida para a escala da apresentação
 *    (0–`maxGrade`, padrão 10) — forms com pontuações máximas diferentes ficam comparáveis;
 *  - a nota do projeto em um formulário = média simples das avaliações enviadas daquele formulário;
 *  - a nota do projeto = média das notas dos formulários que tiveram nota — simples, ou ponderada pelos pesos da
 *    apresentação (form sem nota sai e os pesos dos demais se renormalizam; sem peso definido = peso 0; se nenhum
 *    form com nota tem peso, volta à média simples);
 *  - formulário sem nota (modo "sem nota") ou sem nenhuma avaliação enviada não entra na média;
 *  - empate = mesma posição no ranking; projeto sem nota fica no fim, sem posição;
 *  - "não compareceu" não conta como avaliação esperada; projeto em que todas foram "não compareceu" = `noShow`.
 */

export interface ResultProjectInput {
  id: string;
  name: string;
  formIds: string[];
}

export interface ResultEvaluationInput {
  projectId: string;
  formId: string;
  status: string;
  /** 0–100; null = avaliação sem nota. */
  finalPercentage: number | null;
}

export interface ProjectFormResult {
  formId: string;
  /** 0–maxGrade, 2 casas; null = sem nota. */
  grade: number | null;
  submittedCount: number;
  totalCount: number;
}

export interface ProjectResult {
  projectId: string;
  name: string;
  /** 0–maxGrade, 2 casas; null = sem nota. */
  grade: number | null;
  /** 1 = melhor; null = sem nota. */
  position: number | null;
  submittedCount: number;
  totalCount: number;
  forms: ProjectFormResult[];
  /** Todas as avaliações do projeto foram "não compareceu" (Não apresentou). */
  noShow: boolean;
}

const round2 = (value: number) => Math.round(value * 100) / 100;
const mean = (values: number[]) => (values.length ? values.reduce((sum, v) => sum + v, 0) / values.length : null);

/** Percentual (0–100) na escala da apresentação (0–maxGrade). */
export const percentageToScale = (percentage: number, maxGrade = 10) => round2((percentage * maxGrade) / 100);

/**
 * Quanto cada formulário COM nota pesa na nota do projeto (frações que somam 1). Com pesos: peso ÷ soma dos pesos dos
 * forms com nota (renormaliza); sem pesos (ou soma zero): partes iguais = média simples. Form sem nota fica fora do mapa.
 * `weighted` diz se a conta usou os pesos — a planilha mostra isso por projeto.
 */
export const formSharesOf = (
  forms: Pick<ProjectFormResult, "formId" | "grade">[],
  weights: Map<string, number> | null,
): { shares: Map<string, number>; weighted: boolean } => {
  const graded = forms.filter((f) => f.grade !== null);
  const totalWeight = weights ? graded.reduce((sum, f) => sum + (weights.get(f.formId) ?? 0), 0) : 0;
  const weighted = !!weights && totalWeight > 0;
  return {
    weighted,
    shares: new Map(graded.map((f) => [f.formId, weighted ? (weights!.get(f.formId) ?? 0) / totalWeight : 1 / graded.length])),
  };
};

/** Soma das notas dos forms pela participação de cada um; sem form com nota = null. */
const projectGrade = (forms: ProjectFormResult[], weights: Map<string, number> | null) => {
  const { shares } = formSharesOf(forms, weights);
  if (shares.size === 0) return null;
  return round2(forms.reduce((sum, f) => sum + (f.grade ?? 0) * (shares.get(f.formId) ?? 0), 0));
};

export const computePresentationResults = (
  projects: ResultProjectInput[],
  evaluations: ResultEvaluationInput[],
  formWeights: Map<string, number> | null = null,
  maxGrade = 10,
): ProjectResult[] => {
  const results = projects.map((project) => {
    const noShowCount = evaluations.filter((e) => e.projectId === project.id && e.status === "no_show").length;
    const forms = project.formIds.map((formId) => {
      const rows = evaluations.filter((e) => e.projectId === project.id && e.formId === formId && e.status !== "no_show");
      const submitted = rows.filter((e) => e.status === "completed");
      const graded = submitted.filter((e) => typeof e.finalPercentage === "number").map((e) => e.finalPercentage as number);
      const avg = mean(graded);
      return {
        formId,
        grade: avg === null ? null : percentageToScale(avg, maxGrade),
        submittedCount: submitted.length,
        totalCount: rows.length,
      };
    });
    const totalCount = forms.reduce((sum, f) => sum + f.totalCount, 0);
    return {
      projectId: project.id,
      name: project.name,
      grade: projectGrade(forms, formWeights),
      position: null as number | null,
      submittedCount: forms.reduce((sum, f) => sum + f.submittedCount, 0),
      totalCount,
      forms,
      noShow: totalCount === 0 && noShowCount > 0,
    };
  });

  const ranked = [...results].sort((a, b) => {
    // Sem nota: quem já teve avaliação enviada (só respostas) vem antes de quem não recebeu nenhuma.
    if (a.grade === null && b.grade === null) return b.submittedCount - a.submittedCount || a.name.localeCompare(b.name, "pt-BR");
    if (a.grade === null) return 1;
    if (b.grade === null) return -1;
    return b.grade - a.grade || a.name.localeCompare(b.name, "pt-BR");
  });

  // Ranking "de competição": empatados dividem a posição e a seguinte pula (1, 1, 3).
  ranked.forEach((result, index) => {
    if (result.grade === null) return;
    const previous = ranked[index - 1];
    result.position = previous && previous.grade === result.grade ? previous.position : index + 1;
  });
  return ranked;
};

/** Pesos por formulário definidos na apresentação (`null` = sem pesos: média simples). */
export const formWeightsOf = (settings: IPresentationSettings | null | undefined): Map<string, number> | null => {
  const weights = settings?.grading?.formWeights;
  return weights?.length ? new Map(weights.map((w) => [String(w.formId), w.weight])) : null;
};

/** Situação pela nota de corte (null = sem corte ou sem nota). */
export const passedOf = (grade: number | null, passingGrade: number | null): boolean | null =>
  passingGrade === null || grade === null ? null : grade >= passingGrade;

export const situationOf = (grade: number | null, passingGrade: number | null): "Aprovado" | "Reprovado" | "Sem nota" => {
  const passed = passedOf(grade, passingGrade);
  return passed === null ? "Sem nota" : passed ? "Aprovado" : "Reprovado";
};

/** Por que o projeto ficou fora do ranking (null = está no ranking). */
export const outOfRankingReason = (project: { grade: number | null; submittedCount: number }): string | null =>
  project.grade !== null
    ? null
    : project.submittedCount > 0
      ? "Fora do ranking: avaliações só de coleta (sem nota)"
      : "Fora do ranking: nenhuma avaliação enviada";

/** Observação de um formulário na conta do projeto ("" = entra normalmente). */
export const formNoteOf = (form: { formId: string; grade: number | null; submittedCount: number }, weights: Map<string, number> | null): string => {
  if (form.grade === null) {
    return form.submittedCount > 0 ? "Sem nota (só coleta): fora da conta" : "Sem avaliação enviada: fora da conta";
  }
  return weights && !weights.get(form.formId) ? "Sem peso definido: não pesa na nota" : "";
};
