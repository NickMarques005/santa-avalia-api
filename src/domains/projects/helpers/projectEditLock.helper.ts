import { DateTime } from "luxon";
import type { EventSettings } from "@app-types/features/event/event.settings.types";
import { resolveEventSettings } from "@domains/events/helpers/resolveEventSettings";
import { isDeadlinePassed, parseDeadlineInstant } from "@domains/events/helpers/eventDeadline.helper";
import { DEFAULT_EVENT_TIMEZONE } from "@domains/events/helpers/effectiveEventDates.helper";

export type ProjectEditLockBlock = { code: "PROJECT_EDIT_DEADLINE_PASSED"; reason: string };

/**
 * `submissions.deadline`: depois do prazo os DADOS do projeto (nome, descrição, equipe, disciplinas) ficam travados,
 * a menos que `submissions.allowEditsAfterDeadline` esteja ligado. Avaliação, vínculos e publicação não são afetados.
 */
export const getProjectEditLockBlock = (
  settings: EventSettings | null | undefined,
  now: Date = new Date(),
): ProjectEditLockBlock | null => {
  const { deadline, allowEditsAfterDeadline } = resolveEventSettings(settings).submissions;
  if (allowEditsAfterDeadline === true || !isDeadlinePassed(deadline, now)) return null;

  const instant = parseDeadlineInstant(deadline) as Date;
  const day = DateTime.fromJSDate(instant, { zone: DEFAULT_EVENT_TIMEZONE }).toFormat("dd/MM/yyyy");
  return { code: "PROJECT_EDIT_DEADLINE_PASSED", reason: `O prazo para editar os projetos (${day}) já passou` };
};
