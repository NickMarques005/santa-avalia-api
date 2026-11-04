import type { AcademicEvent } from "@app-types/features/event/event.types";
import { BadRequestError } from "@utils/errors";
import { checkEventPermission } from "@domains/events/helpers/checkEventPermission.helper";

export const EVALUATOR_CANNOT_GRADE = "EVALUATOR_CANNOT_GRADE";

export type GradeCheckEventLike = Pick<AcademicEvent, "settings" | "members">;

/**
 * Nomes dos membros (por `id`) cujo cargo NÃO tem `canGrade` no evento. Organizador passa sempre (mesma regra de
 * `checkEventPermission`). Id fora do evento é ignorado: `resolveEvaluatorSnapshots` já recusa quem não é membro.
 */
export const findMembersWithoutGrade = (event: GradeCheckEventLike, userIds: string[]): string[] => {
  const members = event.members ?? [];
  return userIds.flatMap((userId) => {
    const member = members.find((m) => m.id === userId);
    return member && !checkEventPermission(event as AcademicEvent, member.uid, "canGrade") ? [member.name] : [];
  });
};

/** Designar avaliador exige o cargo habilitado para avaliar (`canGrade`) — antes só o front filtrava isso. */
export const assertEvaluatorsCanGrade = (event: GradeCheckEventLike | null | undefined, userIds: string[]): void => {
  if (!event || userIds.length === 0) return;
  const names = findMembersWithoutGrade(event, userIds);
  if (names.length === 0) return;
  throw new BadRequestError(
    names.length === 1
      ? `${names[0]} não tem permissão para avaliar neste evento (cargo sem "avaliar projetos").`
      : `${names.join(", ")} não têm permissão para avaliar neste evento (cargo sem "avaliar projetos").`,
    EVALUATOR_CANNOT_GRADE,
    { evaluators: names },
  );
};
