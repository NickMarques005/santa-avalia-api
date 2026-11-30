import { IFormHeader, IFormScoringConfig, IFormTheme } from "@domains/forms/models/form.model.types";
import { Form, FormLinkedProjectSummary } from "@app-types/features/form/form.types";
import { FormRepository } from "../repositories/form.repository";
import { FormAssignmentRepository } from "@domains/formAssignments/repositories/formAssignment.repository";
import { EvaluationsRepository } from "@domains/evaluations/repositories/evaluations.repository";
import { EVALUATION_STARTED_STATUSES } from "@domains/evaluations/models/evaluation.model.types";
import { ConflictError } from "@utils/errors";
import { resolveUserObjectId } from "@utils/helpers/user/resolveUserObjectId.helper";
import { withFormSnapshotUrl } from "@utils/helpers/image/resolveAvatarUrl.helper";
import { createEntityFormatter } from "@utils/helpers/format/entityFormatter.helper";
import * as userRepo from "@domains/users/repositories/user.repository";
import { buildActivityActor } from "@domains/activities/helpers/buildActivityActor.helper";
import { recordEventActivity } from "@domains/activities/services/eventActivity.service";
import { emitResourceSocket } from "@domains/events/helpers/emitResourceSocket.helper";
import { EventActivityKind } from "@app-types/features/activity/activity.types";
import { EventResourceSubType } from "@app-types/features/event/event.socket.types";
import { countFormFields } from "../helpers/mapFormSortToDatabase";
import { findEventIdsForMember } from "@domains/events/repositories/eventMembers.repository";
import { findEventNamesByIds } from "@domains/events/repositories/eventCore.repository";
import { Types } from "mongoose";
import crypto from "crypto";

/**
 * `sectionsCount`/`fieldCount` nunca são persistidos — computados aqui pra
 * todo `fmt()` (listagens, get-by-id, create/update/duplicate) em vez de só
 * no feed de "recentes" (`listRecentFormsService`), que antes era o único
 * lugar que chamava `countFormFields`.
 */
const withComputedFormFields = (f: Form): Form => {
  const withSnapshot = withFormSnapshotUrl(f);
  return {
    ...withSnapshot,
    sectionsCount: withSnapshot.sections?.length ?? 0,
    fieldCount: countFormFields(withSnapshot),
  };
};

export const fmt = createEntityFormatter<Form>(withComputedFormFields);

/**
 * Enriquece itens `type:"event"` com `projects` (join em lote
 * FormAssignment -> Project, ver findProjectsByFormIds) — Form não guarda
 * esse vínculo diretamente, é FormAssignment quem faz o contrato
 * form↔projeto (1 form pode estar em vários projetos). Chamado direto em
 * `listFormsService` e nas leituras individuais (`assertFormViewAccess`,
 * `getFormDetailService`) que alimentam o Form Builder; custo é zero quando
 * não há item `type:"event"` no lote (ex.: listagem/leitura de forms
 * `single`).
 */
export const enrichWithProjects = async (items: Form[]): Promise<Form[]> => {
  const eventFormIds = items.filter((i) => i.type === "event").map((i) => i.id);
  const projectsByForm =
    eventFormIds.length > 0
      ? await FormAssignmentRepository.findProjectsByFormIds(eventFormIds)
      : new Map<string, FormLinkedProjectSummary[]>();
  return items.map((item) => ({ ...item, projects: projectsByForm.get(item.id) ?? [] }));
};

/**
 * Respostas de cada form = avaliações concluídas (internas ou externas/magic link — mesmo model) feitas pelo
 * EVENTO ou pela APRESENTAÇÃO que usa o form, somando as cópias (`originFormId`) que as apresentações fazem dele.
 * Descartadas ficam de fora. 2 queries pro lote.
 */
export const countResponsesByForms = async (formIds: string[]): Promise<Map<string, number>> => {
  if (formIds.length === 0) return new Map();
  const copies = await FormRepository.findCopiesByOriginIds(formIds);
  const originByCopy = new Map(copies.map((c) => [String(c._id), String(c.originFormId)]));
  const countByForm = await EvaluationsRepository.countCompletedByForms([...formIds, ...originByCopy.keys()]);

  const totals = new Map(formIds.map((id) => [id, countByForm.get(id) ?? 0]));
  originByCopy.forEach((originId, copyId) => {
    totals.set(originId, (totals.get(originId) ?? 0) + (countByForm.get(copyId) ?? 0));
  });
  return totals;
};

/**
 * Enriquece os itens com `responsesCount` (ver `countResponsesByForms`). Só nas leituras de GESTÃO (listagem e
 * detalhe) — a leitura do Form Builder (`assertFormViewAccess`) não usa e não paga a query.
 */
const enrichWithResponsesCount = async (items: Form[]): Promise<Form[]> => {
  if (items.length === 0) return items;
  const countByForm = await countResponsesByForms(items.map((i) => i.id));
  return items.map((item) => ({ ...item, responsesCount: countByForm.get(item.id) ?? 0 }));
};

/** Join de gestão: projetos vinculados + quantidade de respostas. */
export const enrichForManagement = async (items: Form[]): Promise<Form[]> =>
  enrichWithResponsesCount(await enrichWithProjects(items));

/**
 * Form ligado a projeto PUBLICADO fica congelado quanto a excluir/arquivar/
 * despublicar: o projeto publicado exige todos os forms vinculados publicados
 * (publishProjectService), e excluir/arquivar aqui deixaria o projeto publicado
 * sem formulário. O caminho é despublicar o projeto antes (o que já passa pela
 * checagem de avaliações iniciadas). Só faz sentido pra forms `type:"event"`
 * (single não tem FormAssignment — a consulta volta vazia).
 */
export const assertFormNotLinkedToPublishedProject = async (
  formId: string,
  action: "excluir" | "arquivar" | "despublicar",
): Promise<void> => {
  const linked = await FormAssignmentRepository.findPublishedProjectLinkedToForm(formId);
  if (linked) {
    throw new ConflictError(
      `Este formulário está vinculado ao projeto publicado "${linked.name}". Despublique o projeto antes de ${action} este formulário.`,
    );
  }
};

/** Despublicar/arquivar com revisão aberta deixaria o rascunho órfão: publique ou descarte a revisão antes. */
export const assertNoOpenRevision = (form: { revisionState?: unknown }, action: string): void => {
  if (form.revisionState) {
    throw new ConflictError(`Há uma revisão aberta deste formulário — publique ou descarte a revisão antes de ${action}.`, "FORM_REVISION_OPEN");
  }
};

/**
 * Excluir o formulário rompe os vínculos (`cascadeUnlinkFormAssignmentsByForm`) e com eles as avaliações já
 * iniciadas/concluídas — trabalho dos avaliadores que ficaria órfão. Só sobra como caminho arquivar.
 */
export const assertFormHasNoStartedEvaluations = async (formId: string): Promise<void> => {
  const started = await EvaluationsRepository.countByFormAndStatuses(formId, EVALUATION_STARTED_STATUSES);
  if (started > 0) {
    throw new ConflictError(
      "Este formulário já tem avaliações em andamento ou concluídas e não pode ser excluído. Para preservá-las, arquive-o.",
    );
  }
};

export type CreateOpts = {
  title: string;
  description?: string;
  type: "single" | "event";
  eventId?: string | null;
  ownerId?: string | null;
  createdBy?: string | null;
  theme?: IFormTheme;
  scoring?: IFormScoringConfig;
  header?: IFormHeader;
  /** Parcial por contrato do frontend — normalizado (merge com defaults) em createFormService. */
  settings?: unknown;
};

export type ListOpts = {
  search?: string;
  type?: string | null;
  eventId?: string | null;
  eventIds?: string[] | null;
  ownerId?: string | null;
  status?: string | null;
  visibility?: string | null;
  sort?: string | null;
  needsAttention?: boolean | null;
  page?: number;
  limit?: number;
  ids?: string[] | null;
  editorId?: string | null;
  withOpenRevision?: boolean | null;
  visibleTo?: { ownerId: string; eventIds: string[] } | null;
  publicOnly?: boolean | null;
  ownerIdOrEventIds?: { ownerId: string | null; eventIds: string[] } | null;
  workedBy?: { ownerId: string; eventIds: string[] } | null;
  excludeId?: string | null;
};

export type ListResult = {
  items: Form[];
  total: number;
  page: number;
  limit: number;
  totalPages: number;
};

/**
 * EventActivity + socket kind:"resource" para mudanças em Form. Best-effort —
 * nunca derruba a resposta da request. Forms `single` (sem eventId) não
 * emitem nada, já que não há room de evento pra transmitir.
 */
export const notifyFormChange = async (
  form: Form,
  userId: string | null | undefined,
  subType: EventResourceSubType,
  kind: EventActivityKind,
  message: string,
  opts?: { skipActivity?: boolean },
) => {
  if (!form.eventId) return;
  try {
    const actingUser = userId ? await userRepo.findUserByUid(userId) : null;
    const actor = actingUser ? buildActivityActor(actingUser) : undefined;

    // skipActivity: usado pelo bulk (deleteManyFormsService/
    // archiveManyFormsService), que grava 1 única EventActivity resumindo o
    // lote inteiro em vez de 1 por item.
    if (!opts?.skipActivity) {
      await recordEventActivity({
        eventId: form.eventId,
        kind,
        scope: "form",
        message,
        entity: { type: "form", label: form.title },
        actor,
        resources: { formId: form.id },
      });
    }

    emitResourceSocket(
      form.eventId,
      "form",
      subType,
      form.id,
      actor?.id ?? userId ?? "system",
      subType === "form_deleted" ? undefined : form,
    );
  } catch (err) {
    console.error("(notifyFormChange) Falha ao registrar activity/emitir socket:", err);
  }
};

/**
 * Enriquece itens `type:"event"` com `eventName` — necessário nas listagens
 * cross-evento (`scope=project`/`all` de `listMyFormsService`, feed global
 * de `listRecentFormsService`), onde o cliente mistura forms de vários
 * eventos e não tem, como em `GET /events/:eventId/forms`, um único
 * contexto de evento já conhecido.
 */
export const enrichWithEventNames = async <T extends { type: string; eventId?: string | null }>(
  items: T[],
): Promise<(T & { eventName?: string })[]> => {
  const eventIds = [
    ...new Set(items.filter((i) => i.type === "event" && i.eventId).map((i) => i.eventId as string)),
  ];
  if (eventIds.length === 0) return items;
  const namesById = await findEventNamesByIds(eventIds);
  return items.map((item) =>
    item.type === "event" && item.eventId ? { ...item, eventName: namesById.get(item.eventId) } : item,
  );
};

/**
 * Popula `createdBy` (ObjectId cru → AppUser compacto) num lote de forms —
 * mesmo padrão já usado em `listRecentFormsService`, extraído aqui pra
 * também alimentar `listMyFormsService`: o card/coluna de
 * formulário `single` precisa mostrar o dono (id/name/avatar/role) e o
 * frontend precisa do id pra decidir `isOwner` (gate de ações e de
 * navegação pro Form Builder).
 */
export const enrichWithCreatedBy = async <T extends { createdBy?: string | null }>(
  items: T[],
): Promise<(T & { createdBy?: import("@app-types/user/user.types").AppUser })[]> => {
  const createdByIds = [...new Set(items.filter((i) => i.createdBy).map((i) => String(i.createdBy)))];
  if (createdByIds.length === 0) return items as (T & { createdBy?: undefined })[];
  const usersById = await userRepo.findUsersByIdsLean(createdByIds);
  return items.map((item) => ({
    ...item,
    createdBy: item.createdBy ? usersById.get(String(item.createdBy)) : undefined,
  }));
};

/**
 * `all` = públicos ou meus; `mine` = tudo que sou dono (avulso e de evento); `individual` = só os avulsos meus (usado ao
 * escolher um form para o evento); `project` = forms dos eventos de que participo; `public` = públicos publicados de qualquer dono.
 */
// `worked` = os meus + os de evento que já editei (aba Recentes do builder); não tem contagem própria nos `counts`.
export type MyFormsScope = "individual" | "project" | "all" | "mine" | "public" | "worked";
export type MyFormsCountScope = Exclude<MyFormsScope, "worked">;

export type ListMyFormsOpts = {
  uid: string;
  scope?: MyFormsScope;
  search?: string;
  status?: string | null;
  sort?: string | null;
  page?: number;
  limit?: number;
  /**
   * Só se aplica a `scope: "project"` — restringe a forms `event` onde o
   * requester já participou de pelo menos uma edição, não
   * apenas estar no mesmo evento. Ignorado nos demais escopos.
   */
  editedByMe?: boolean;
  /** Filtro "Sendo editados agora": só forms que o usuário editou com OUTRAS pessoas editando agora (toast "Ver"). */
  editingNow?: boolean;
  /** Com `status: "draft"`: inclui os publicados com revisão aberta. */
  withOpenRevision?: boolean;
  /** Tira um form do resultado (o que está aberto no builder). */
  excludeFormId?: string | null;
};

/** Id que nunca existe: `ids: []` no repositório significa "sem filtro", e o filtro vazio precisa listar nada. */
export const NO_MATCH_ID = "000000000000000000000000";

export const RECENT_FORMS_WINDOW_MS = 48 * 60 * 60 * 1000;

/** Quantos forms mais recentes um folder de evento traz por padrão na sidebar de Importar Questões. */
export const IMPORTABLE_EVENT_FORMS_PREVIEW_LIMIT = 5;

/** `Form` (+ eventName opcional) -> DTO leve usado pelas abas Recentes/Eventos da sidebar de Importar Questões. */
export const toImportableFormItem = (f: Form & { eventName?: string }) => ({
  id: f.id,
  title: f.title,
  formSnapshotUrl: f.formSnapshotUrl ?? null,
  type: f.type,
  createdAt: f.createdAt,
  updatedAt: f.updatedAt,
  questionsCount: f.fieldCount ?? 0,
  eventName: f.eventName,
  eventId: f.eventId,
});

export const generateViewToken = () => crypto.randomBytes(32).toString("hex");

/** Forms com status "draft", qualquer tipo/dono — usado por `getFormBuilderStatsService` (openDraftsCount), que é global ("de qualquer avaliador"), diferente de `getFormsUserStatsService` (escopado ao usuário). */
export const countDraftForms = () => FormRepository.count({ status: "draft" });

/**
 * Stats do banner do Form Builder overview.
 * `buildingNowCount` vem da presença de socket em memória
 * (`formBuilderPresence.store.ts`, alimentada pelos eventos `form:join`/
 * `form:leave` emitidos pela tela do Builder) — contagem de forms distintos
 * com pelo menos uma sessão de edição aberta agora, em toda a plataforma.
 * `openDraftsCount` é global ("de qualquer avaliador", já era essa a
 * descrição no frontend) — não filtra por `uid`.
 */
const PRESENCE_MAX_IDS = 100;

type PresenceAccessForm = Awaited<ReturnType<typeof FormRepository.findPresenceAccess>>[number];

/** Dono, criador ou já editou (editorIds). */
export const isFormRelatedToUser = (form: PresenceAccessForm, userId: string): boolean =>
  String(form.ownerId) === userId ||
  String(form.createdBy) === userId ||
  (form.editorIds ?? []).some((id) => String(id) === userId);

/**
 * Quem pode ver quem está editando um form: quem tem relação com ele (dono/criador/editor) e, se for form de
 * evento, continua membro do evento — mesma regra das listas de Meus Formulários / Recursos do evento.
 */
export const loadPresenceAccess = async (uid: string, formIds: string[]) => {
  const ids = [...new Set(formIds.filter((id) => Types.ObjectId.isValid(id)))].slice(0, PRESENCE_MAX_IDS);
  const userOid = ids.length ? await resolveUserObjectId(uid) : null;
  if (!userOid) return { userId: null, forms: [] as PresenceAccessForm[], memberEvents: new Set<string>() };
  const [forms, memberEventIds] = await Promise.all([
    FormRepository.findPresenceAccess(ids),
    findEventIdsForMember(userOid),
  ]);
  return { userId: String(userOid), forms, memberEvents: new Set(memberEventIds) };
};

export const isEventFormOfMember = (form: PresenceAccessForm, memberEvents: Set<string>): boolean =>
  form.type === "event" && !!form.eventId && memberEvents.has(String(form.eventId));

export const OVERVIEW_WINDOW_DAYS = 14;
export const OVERVIEW_STALE_DRAFT_DAYS = 14;
export const OVERVIEW_TIMEZONE = "America/Sao_Paulo";
export const DAY_MS = 24 * 60 * 60 * 1000;

export const toDayKey = (date: Date) => date.toLocaleDateString("en-CA", { timeZone: OVERVIEW_TIMEZONE });
export const toPercent = ({ completed, eligible }: { completed: number; eligible: number }) =>
  eligible > 0 ? Math.round((completed / eligible) * 100) : null;
