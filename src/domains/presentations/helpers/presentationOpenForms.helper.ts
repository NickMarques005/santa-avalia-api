/**
 * Vínculos (projeto×form) ABERTOS da apresentação — função PURA. Aberto = ninguém designado nem com a vaga pega
 * (sem entrada em `formEvaluators`) e nenhuma avaliação existente para o par (ex.: convite externo já o ocupa).
 * Um vínculo aberto espera UMA avaliação: entra nas contagens como 1 pendente até alguém pegar.
 */
export interface OpenFormsProjectInput {
  _id: unknown;
  formIds?: unknown[];
  formEvaluators?: Array<{ formId: unknown }> | null;
}

export interface OpenFormsEvaluationInput {
  projectId: unknown;
  formId: unknown;
}

export const formPairKey = (projectId: unknown, formId: unknown) => `${String(projectId)}:${String(formId)}`;

/** Pares abertos, na ordem dos projetos e dos forms de cada um. */
export const listOpenFormPairs = (
  projects: OpenFormsProjectInput[],
  evaluations: OpenFormsEvaluationInput[],
): Array<{ projectId: string; formId: string }> => {
  const taken = new Set(evaluations.map((e) => formPairKey(e.projectId, e.formId)));
  return projects.flatMap((project) => {
    const designated = new Set((project.formEvaluators ?? []).map((entry) => String(entry.formId)));
    return (project.formIds ?? [])
      .map(String)
      .filter((formId) => !designated.has(formId) && !taken.has(formPairKey(project._id, formId)))
      .map((formId) => ({ projectId: String(project._id), formId }));
  });
};

/** Quantos vínculos abertos (sem avaliação) cada projeto tem — a parte "esperada" que ainda não virou avaliação. */
export const countOpenFormsByProject = (
  projects: OpenFormsProjectInput[],
  evaluations: OpenFormsEvaluationInput[],
): Map<string, number> => {
  const counts = new Map<string, number>();
  for (const pair of listOpenFormPairs(projects, evaluations)) counts.set(pair.projectId, (counts.get(pair.projectId) ?? 0) + 1);
  return counts;
};
