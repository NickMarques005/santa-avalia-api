import { Types } from "mongoose";
import * as eventCoreRepo from "../repositories/eventCore.repository";
import * as projectRepo from "../../projects/repositories/project.repository";
import { FormRepository } from "../../forms/repositories/form.repository";
import { FormAssignmentRepository } from "../../formAssignments/repositories/formAssignment.repository";
import { ProjectSessionAssignmentRepository } from "../../eventSessions/repositories/projectSessionAssignment.repository";
import { DEFAULT_EVENT_TIMEZONE } from "../helpers/effectiveEventDates.helper";
import { BadRequestError, NotFoundError } from "@utils/errors";
import type { EventPublishSchedule } from "@app-types/features/event/event.socket.types";
import type {
  EventPublishReadiness,
  EventReadinessCode,
  EventReadinessFixTarget,
  EventReadinessIssue,
  EventReadinessItem,
  EventReadinessSeverity,
} from "@app-types/features/event/event.readiness.types";

/** Teto de itens listados por problema — o total real vai em `meta.count`. */
const MAX_ITEMS_PER_ISSUE = 20;

/** Documento (ou lean) mínimo do evento que a checagem lê — evita reconsultar quando o caller já tem o evento. */
type ReadinessEventSource = {
  _id: Types.ObjectId | string;
  period?: unknown;
  effectiveStartAt?: Date | string | null;
  effectiveEndAt?: Date | string | null;
  description?: string | null;
  image?: { url?: string | null } | null;
  memberIds?: Array<Types.ObjectId | string>;
  organizerIds?: Array<Types.ObjectId | string>;
  settings?: {
    registration?: { enabled?: boolean; registrationDeadline?: string | null };
    evaluation?: { sessionMode?: "assigned" | "free" };
  };
};

const plural = (n: number, one: string, many: string) => (n === 1 ? one : many);

const toDate = (value: Date | string | null | undefined): Date | null => {
  if (!value) return null;
  const d = value instanceof Date ? value : new Date(value);
  return Number.isNaN(d.getTime()) ? null : d;
};

/**
 * Agenda que o publish vai criar (jobs `event-start`/`event-end`) — calculada aqui para o front poder
 * mostrar "Iniciará em …" ANTES de o usuário confirmar. `null` se o período ainda não define início/fim.
 */
export const computePublishSchedule = (
  event: Pick<ReadinessEventSource, "effectiveStartAt" | "effectiveEndAt">,
  now: Date = new Date(),
): EventPublishSchedule | null => {
  const start = toDate(event.effectiveStartAt);
  const end = toDate(event.effectiveEndAt);
  if (!start || !end) return null;
  return {
    scheduledStartAt: start.toISOString(),
    scheduledEndAt: end.toISOString(),
    startsImmediately: start.getTime() <= now.getTime(),
  };
};

/**
 * Fonte única da prontidão de publicação (Fase 1.A). O front só consome o resultado; `publishEvent`
 * reexecuta esta função e recusa com 422 se houver blocker — nunca confia numa checagem client-side.
 */
export const computeEventReadiness = async (
  eventOrId: string | ReadinessEventSource,
): Promise<EventPublishReadiness> => {
  let event: ReadinessEventSource;
  if (typeof eventOrId === "string") {
    if (!Types.ObjectId.isValid(eventOrId)) throw new BadRequestError("ID inválido.");
    const found = await eventCoreRepo.findEventById(eventOrId);
    if (!found) throw new NotFoundError("Evento não encontrado.");
    event = found.toObject() as unknown as ReadinessEventSource;
  } else {
    event = eventOrId;
  }

  const eventId = String(event._id);
  const now = new Date();
  const issues: EventReadinessIssue[] = [];

  const add = (
    code: EventReadinessCode,
    severity: EventReadinessSeverity,
    fixTarget: EventReadinessFixTarget,
    message: string,
    extra?: { items?: EventReadinessItem[]; count?: number },
  ) => {
    const count = extra?.count ?? extra?.items?.length;
    issues.push({
      code,
      severity,
      message,
      meta: {
        fixTarget,
        ...(count !== undefined ? { count } : {}),
        ...(extra?.items ? { items: extra.items.slice(0, MAX_ITEMS_PER_ISSUE) } : {}),
      },
    });
  };
  const blocker = (
    code: EventReadinessCode,
    fixTarget: EventReadinessFixTarget,
    message: string,
    extra?: { items?: EventReadinessItem[]; count?: number },
  ) => add(code, "blocker", fixTarget, message, extra);
  const warning = (
    code: EventReadinessCode,
    fixTarget: EventReadinessFixTarget,
    message: string,
    extra?: { items?: EventReadinessItem[]; count?: number },
  ) => add(code, "warning", fixTarget, message, extra);

  // ── Período ─────────────────────────────────────────────────────────────
  const start = toDate(event.effectiveStartAt);
  const end = toDate(event.effectiveEndAt);
  if (!event.period || !start || !end) {
    blocker("period_missing", "info", "Defina o período do evento (datas e horários) antes de publicar.");
  } else if (start.getTime() >= end.getTime()) {
    blocker("period_invalid", "info", "O início do evento precisa ser anterior ao fim.");
  } else if (end.getTime() <= now.getTime()) {
    // Início no passado + fim no futuro é permitido (o evento inicia imediatamente); fim no passado nunca.
    blocker("period_ended", "info", "O período do evento já terminou — ajuste as datas para uma data futura.");
  }

  // ── Recursos do evento ──────────────────────────────────────────────────
  const [allProjects, assignments] = await Promise.all([
    projectRepo.findProjectsByEventId(eventId),
    FormAssignmentRepository.findRawByEvent(eventId),
  ]);
  // Projeto arquivado está fora do escopo de avaliação do evento.
  const projects = allProjects.filter((p) => (p as { isArchived?: boolean }).isArchived !== true);
  const projectIds = new Set(projects.map((p) => String(p._id)));
  const projectName = new Map(projects.map((p) => [String(p._id), p.name as string]));
  const activeAssignments = assignments.filter((a) => projectIds.has(String(a.projectId)));

  if (projects.length === 0) {
    blocker("no_projects", "projects", "Adicione ao menos um projeto ao evento.");
  } else {
    const assignmentsByProject = new Map<string, typeof activeAssignments>();
    for (const a of activeAssignments) {
      const key = String(a.projectId);
      const list = assignmentsByProject.get(key);
      if (list) list.push(a);
      else assignmentsByProject.set(key, [a]);
    }

    // Todos os projetos com formulário vinculado
    const withoutForm = projects.filter((p) => !assignmentsByProject.has(String(p._id)));
    if (withoutForm.length > 0) {
      blocker(
        "project_without_form",
        "form_assignments",
        `${withoutForm.length} ${plural(withoutForm.length, "projeto sem nenhum formulário vinculado", "projetos sem nenhum formulário vinculado")}.`,
        { items: withoutForm.map((p) => ({ id: String(p._id), name: p.name as string })), count: withoutForm.length },
      );
    }

    // Todos os formulários vinculados publicados
    const formIds = [...new Set(activeAssignments.map((a) => String(a.formId)))];
    if (formIds.length > 0) {
      const forms = await FormRepository.findStatusesByIds(formIds);
      const statusByForm = new Map(forms.map((f) => [String(f._id), f.status]));
      const unpublishedForms = formIds.filter((id) => statusByForm.get(id) !== "published");
      if (unpublishedForms.length > 0) {
        blocker(
          "form_not_published",
          "forms",
          `${unpublishedForms.length} ${plural(unpublishedForms.length, "formulário vinculado ainda não foi publicado", "formulários vinculados ainda não foram publicados")}.`,
          { count: unpublishedForms.length },
        );
      }
    }

    // Todos os projetos publicados (trava a configuração — ver publishProjectService)
    const unpublishedProjects = projects.filter((p) => p.isPublished !== true);
    if (unpublishedProjects.length > 0) {
      blocker(
        "project_not_published",
        "projects",
        `${unpublishedProjects.length} ${plural(unpublishedProjects.length, "projeto ainda não foi publicado", "projetos ainda não foram publicados")}.`,
        {
          items: unpublishedProjects.map((p) => ({ id: String(p._id), name: p.name as string })),
          count: unpublishedProjects.length,
        },
      );
    }

    // Pesos relativos: soma 100 por projeto (só quando algum peso foi definido — mesma regra do publish de projeto)
    const badWeights: EventReadinessItem[] = [];
    for (const [projectId, list] of assignmentsByProject) {
      const weighted = list.filter((a) => a.relativeWeight != null);
      if (weighted.length === 0) continue;
      const sum = weighted.reduce((acc, a) => acc + (a.relativeWeight ?? 0), 0);
      if (Math.abs(sum - 100) > 0.001) {
        badWeights.push({ id: projectId, name: projectName.get(projectId) ?? projectId, detail: `soma ${sum}` });
      }
    }
    if (badWeights.length > 0) {
      blocker(
        "weights_not_100",
        "form_assignments",
        `${badWeights.length} ${plural(badWeights.length, "projeto com pesos relativos que não somam 100", "projetos com pesos relativos que não somam 100")}.`,
        { items: badWeights, count: badWeights.length },
      );
    }

    // Sessões designadas (só quando o modo exige)
    if ((event.settings?.evaluation?.sessionMode ?? "free") === "assigned" && activeAssignments.length > 0) {
      const psa = await ProjectSessionAssignmentRepository.findByFormAssignmentIds(
        activeAssignments.map((a) => String(a._id)),
      );
      const assigned = new Set(psa.map((s) => String(s.formAssignmentId)));
      const unassigned = activeAssignments.filter((a) => !assigned.has(String(a._id)));
      if (unassigned.length > 0) {
        blocker(
          "sessions_unassigned",
          "sessions",
          `${unassigned.length} ${plural(unassigned.length, "vínculo formulário×projeto ainda não foi designado a nenhuma sessão", "vínculos formulário×projeto ainda não foram designados a nenhuma sessão")}.`,
          { count: unassigned.length },
        );
      }
    }

    // Avaliadores: ao menos 1 atribuído (ou vínculo aberto, onde o próprio avaliador entra) e nenhum
    // vínculo restrito sem avaliador. `no_evaluators` já cobre o caso "ninguém em lugar nenhum", então
    // o detalhe por vínculo restrito só aparece quando existe alguém atribuído em outro vínculo.
    const hasAnyEvaluator = activeAssignments.some((a) => (a.gradedEvaluators?.length ?? 0) > 0);
    const hasOpenAssignment = activeAssignments.some((a) => a.accessMode === "open");
    if (activeAssignments.length > 0) {
      if (!hasAnyEvaluator && !hasOpenAssignment) {
        blocker("no_evaluators", "form_assignments", "Nenhum avaliador foi atribuído aos projetos do evento.");
      } else {
        const restrictedWithout = activeAssignments.filter(
          (a) => (a.accessMode ?? "restricted") === "restricted" && (a.gradedEvaluators?.length ?? 0) === 0,
        );
        if (restrictedWithout.length > 0) {
          const byProject = new Map<string, EventReadinessItem>();
          for (const a of restrictedWithout) {
            const id = String(a.projectId);
            byProject.set(id, { id, name: projectName.get(id) ?? id });
          }
          blocker(
            "restricted_without_evaluator",
            "form_assignments",
            `${byProject.size} ${plural(byProject.size, "projeto com vínculo restrito sem nenhum avaliador", "projetos com vínculo restrito sem nenhum avaliador")}.`,
            { items: [...byProject.values()], count: byProject.size },
          );
        }
      }
    }
  }

  // ── Avisos (não bloqueiam) ──────────────────────────────────────────────
  const organizerIds = new Set((event.organizerIds ?? []).map(String));
  const nonOrganizerMembers = (event.memberIds ?? []).map(String).filter((id) => !organizerIds.has(id));
  if (nonOrganizerMembers.length === 0) {
    warning("no_members", "members", "O evento não tem nenhum membro além dos organizadores.");
  }
  if (!event.description?.trim()) {
    warning("missing_description", "info", "O evento ainda não tem descrição.");
  }
  if (!event.image?.url) {
    warning("missing_banner", "info", "O evento ainda não tem imagem de capa.");
  }
  const registration = event.settings?.registration;
  if (registration?.enabled && !registration.registrationDeadline) {
    warning(
      "registration_without_deadline",
      "settings",
      "As inscrições estão abertas mas sem prazo — elas continuarão abertas durante o evento.",
    );
  }

  return {
    canPublish: !issues.some((i) => i.severity === "blocker"),
    issues,
    schedule: computePublishSchedule(event, now),
    timezone: DEFAULT_EVENT_TIMEZONE,
    computedAt: now.toISOString(),
  };
};
