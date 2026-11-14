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
 *  - empate = mesma posição no ranking; projeto sem nota fica no fim, sem posição.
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
}

const round2 = (value: number) => Math.round(value * 100) / 100;
const mean = (values: number[]) => (values.length ? values.reduce((sum, v) => sum + v, 0) / values.length : null);

/** Percentual (0–100) na escala da apresentação (0–maxGrade). */
export const percentageToScale = (percentage: number, maxGrade = 10) => round2((percentage * maxGrade) / 100);

/** Média ponderada com renormalização; `null` (sem pesos) ou soma zero = média simples. */
const projectGrade = (forms: ProjectFormResult[], weights: Map<string, number> | null) => {
  const graded = forms.filter((f) => f.grade !== null) as (ProjectFormResult & { grade: number })[];
  if (graded.length === 0) return null;
  const totalWeight = weights ? graded.reduce((sum, f) => sum + (weights.get(f.formId) ?? 0), 0) : 0;
  if (!weights || totalWeight <= 0) return round2(mean(graded.map((f) => f.grade)) as number);
  return round2(graded.reduce((sum, f) => sum + f.grade * (weights.get(f.formId) ?? 0), 0) / totalWeight);
};

export const computePresentationResults = (
  projects: ResultProjectInput[],
  evaluations: ResultEvaluationInput[],
  formWeights: Map<string, number> | null = null,
  maxGrade = 10,
): ProjectResult[] => {
  const results = projects.map((project) => {
    const forms = project.formIds.map((formId) => {
      const rows = evaluations.filter((e) => e.projectId === project.id && e.formId === formId);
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
    return {
      projectId: project.id,
      name: project.name,
      grade: projectGrade(forms, formWeights),
      position: null as number | null,
      submittedCount: forms.reduce((sum, f) => sum + f.submittedCount, 0),
      totalCount: forms.reduce((sum, f) => sum + f.totalCount, 0),
      forms,
    };
  });

  const ranked = [...results].sort((a, b) => {
    if (a.grade === null && b.grade === null) return a.name.localeCompare(b.name, "pt-BR");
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
