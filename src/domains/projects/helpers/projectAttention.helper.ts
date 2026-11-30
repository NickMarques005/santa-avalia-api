import type { ProjectAssignmentIssues } from "@domains/formAssignments/repositories/formAssignment.repository";
import type { ProjectAttentionReason } from "@app-types/features/project/project.types";

/**
 * Por que o projeto está "Em atenção" — fonte única do filtro `needsAttention`, dos motivos em cada item da
 * listagem e da Visão Geral. `issues` undefined = projeto sem nenhum vínculo de formulário.
 */
export const getProjectAttentionReasons = (issues: ProjectAssignmentIssues | undefined): ProjectAttentionReason[] => {
  if (!issues) return [{ code: "no-form", message: "Projeto sem nenhum formulário vinculado." }];

  const reasons: ProjectAttentionReason[] = [];
  if (issues.unpublishedForms > 0) {
    reasons.push({
      code: "unpublished-form",
      message:
        issues.unpublishedForms === 1
          ? "Formulário vinculado ainda não publicado."
          : `${issues.unpublishedForms} formulários vinculados ainda não publicados.`,
    });
  }
  if (issues.restrictedWithoutEvaluators > 0) {
    reasons.push({
      code: "restricted-no-evaluator",
      message: "Vínculo restrito sem nenhum avaliador designado.",
    });
  }
  return reasons;
};

/** Projetos com vínculo e sem nenhuma pendência — o complemento disso (incl. sem vínculo) é o "Em atenção". */
export const getProjectIdsWithoutAttention = (issuesByProject: Map<string, ProjectAssignmentIssues>): string[] =>
  Array.from(issuesByProject.entries())
    .filter(([, issues]) => getProjectAttentionReasons(issues).length === 0)
    .map(([projectId]) => projectId);
