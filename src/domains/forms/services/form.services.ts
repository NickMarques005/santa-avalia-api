import {
  IForm,
  IFormHeader,
  IFormScoringConfig,
  IFormSection,
  IFormSettings,
  IFormTheme,
} from "@app-types/models/form.model.types";
import { Form, FormLinkedProjectSummary } from "@app-types/features/form/form.types";
import { FormRepository } from "../repositories/form.repository";
import { FormBinRepository } from "../repositories/formBin.repository";
import { purgeForms } from "./formPurge.service";
import { FormAssignmentRepository } from "@domains/formAssignments/repositories/formAssignment.repository";
import { getFormAttentionReasons } from "../helpers/formAttention.helper";
import { FormAssignmentService } from "@domains/formAssignments/services/formAssignment.service";
import { EvaluationsRepository } from "@domains/evaluations/repositories/evaluations.repository";
import { EVALUATION_STARTED_STATUSES } from "@app-types/models/evaluation.model.types";
import { BadRequestError, ConflictError, ForbiddenError, NotFoundError, userSafeMessage } from "@utils/errors";
import { AcademicEventModel } from "@domains/events/models/event.model";
import { isEventClosedStatus } from "@domains/projects/helpers/projectStatus.helper";
import { PresentationProjectModel } from "@domains/presentations/models/presentation-project.model";
import { loadPresentationForActor } from "@domains/presentations/helpers/presentationAccess.helper";
import { resolveUserObjectId } from "@utils/helpers/user/resolveUserObjectId.helper";
import { withFormSnapshotUrl } from "@utils/helpers/image/resolveAvatarUrl.helper";
import { createEntityFormatter } from "@utils/helpers/format/entityFormatter.helper";
import * as userRepo from "@domains/users/repositories/user.repository";
import { buildActivityActor } from "@domains/activities/helpers/buildActivityActor.helper";
import { getRecentActivityForResource, recordEventActivity } from "@domains/activities/services/eventActivity.service";
import { recordBulkActivity } from "@domains/activities/helpers/recordBulkActivity.helper";
import { buildBulkActivityMessage } from "@domains/activities/helpers/bulkActivityMessage.helper";
import { emitResourceSocket } from "@domains/events/helpers/emitResourceSocket.helper";
import { EventActivityKind, EventActivityLogEntry } from "@app-types/features/activity/activity.types";
import { EventResourceSubType } from "@app-types/features/event/event.socket.types";
import { countFormFields } from "../helpers/mapFormSortToDatabase";
import { buildFormSectionSummaries, FormSectionSummaryDto } from "../helpers/buildFormSectionSummaries.helper";
import { normalizeFormSettings } from "../helpers/normalizeFormSettings";
import { DEFAULT_FORM_SETTINGS } from "../helpers/defaultFormSettings";
import { findEventIdsForMember } from "@domains/events/repositories/eventMembers.repository";
import * as eventListingService from "@domains/events/services/eventListing.service";
import { findEventNamesByIds, findListedEventIds } from "@domains/events/repositories/eventCore.repository";
import { getEventWithMembers } from "@domains/events/helpers/loadEventWithMembers.helper";
import { checkAndNotifyMainTaskProgress } from "@domains/events/services/eventMainTasks.service";
import { checkEventPermission } from "@domains/events/helpers/checkEventPermission.helper";
import { FormTemplateRepository } from "@domains/templates/form/repositories/form-template.repository";
import { Types } from "mongoose";
import crypto from "crypto";
import { resolveImageField, resolveFormSnapshotField, syncSectionImages, referenceSectionImages, referenceSingleImage, referenceHeaderImages } from "../helpers/syncSectionImages.helper";
import { normalizeFormSections } from "../helpers/normalizeFormContent.helper";
import { canEditForm } from "../helpers/canEditForm.helper";
import { collectFormFlowIssues, FlowIssueSection } from "../helpers/formFlowIssues.helper";
import { collectQuestionConfigIssues, ConfigIssueQuestion } from "../helpers/questionConfigIssues.helper";
import { AutoScoringIssueSection, collectAutoScoringIssues, collectWeightDistributionIssues } from "../helpers/autoScoringIssues.helper";
import { resolveMaxScore } from "@domains/evaluations/utils/scoring/gradeMode.helper";
import {
  assertFormNotClosed,
  assertFormStructureEditable,
  isFormStructureLocked,
  pickScoringSettings,
} from "../helpers/formStructureLock.helper";
import { flushActiveFormDoc, syncFormDocLock } from "@resources/yjs/formYjsDoc";
import * as formBuilderPresenceStore from "@resources/socket/presence/formBuilderPresence.store";
import type { FormEditingNowItem } from "@app-types/features/formBuilder/formBuilderPresence.types";
import { bold } from "@utils/helpers/format/inlineMarkup.helper";
import { releaseFormRevision } from "./formRevisionRelease";
import { recordFormEdit } from "@domains/admin/services/usageRecorder.service";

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
const enrichWithProjects = async (items: Form[]): Promise<Form[]> => {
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
const countResponsesByForms = async (formIds: string[]): Promise<Map<string, number>> => {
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
const enrichForManagement = async (items: Form[]): Promise<Form[]> =>
  enrichWithResponsesCount(await enrichWithProjects(items));

/**
 * Form ligado a projeto PUBLICADO fica congelado quanto a excluir/arquivar/
 * despublicar: o projeto publicado exige todos os forms vinculados publicados
 * (publishProjectService), e excluir/arquivar aqui deixaria o projeto publicado
 * sem formulário. O caminho é despublicar o projeto antes (o que já passa pela
 * checagem de avaliações iniciadas). Só faz sentido pra forms `type:"event"`
 * (single não tem FormAssignment — a consulta volta vazia).
 */
const assertFormNotLinkedToPublishedProject = async (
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
const assertNoOpenRevision = (form: { revisionState?: unknown }, action: string): void => {
  if (form.revisionState) {
    throw new ConflictError(`Há uma revisão aberta deste formulário — publique ou descarte a revisão antes de ${action}.`, "FORM_REVISION_OPEN");
  }
};

/**
 * Excluir o formulário rompe os vínculos (`cascadeUnlinkFormAssignmentsByForm`) e com eles as avaliações já
 * iniciadas/concluídas — trabalho dos avaliadores que ficaria órfão. Só sobra como caminho arquivar.
 */
const assertFormHasNoStartedEvaluations = async (formId: string): Promise<void> => {
  const started = await EvaluationsRepository.countByFormAndStatuses(formId, EVALUATION_STARTED_STATUSES);
  if (started > 0) {
    throw new ConflictError(
      "Este formulário já tem avaliações em andamento ou concluídas e não pode ser excluído. Para preservá-las, arquive-o.",
    );
  }
};

type CreateOpts = {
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

type ListOpts = {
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

type ListResult = {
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

/** Cria form novo — sempre vazio (`sections: []`), conteúdo é tarefa do Form Builder (fora de escopo). */
export const createFormService = async (opts: CreateOpts): Promise<Form> => {
  const { title, description = "", type, eventId = null, ownerId = null, createdBy = null, theme, scoring, header, settings } = opts;

  if (type === "event" && !eventId) {
    throw new BadRequestError("eventId obrigatório para formulários do tipo 'event'.");
  }
  if (type === "single" && !ownerId) {
    throw new BadRequestError("ownerId obrigatório para formulários do tipo 'single'.");
  }

  const createdByOid = await resolveUserObjectId(createdBy);
  const ownerOid = await resolveUserObjectId(ownerId);
  const normalizedSettings = normalizeFormSettings(settings);

  const payload: Partial<IForm> & { createdBy?: typeof createdByOid } = {
    title,
    description,
    sections: [],
    theme,
    scoring,
    header,
    settings: normalizedSettings,
    type,
    eventId: type === "event" && eventId ? new Types.ObjectId(eventId) : null,
    ownerId: type === "single" ? ownerOid : null,
    isPublished: false,
    status: "draft",
    createdBy: createdByOid,
  };

  const created = await FormRepository.create(payload);
  const formOut = fmt<Form>(created);
  notifyFormChange(formOut, createdBy, "form_created", "form-created", `Formulário ${bold(formOut.title)} foi criado.`);
  // forms (EventMainTask) pode ter virado true com essa criação — só se for form de evento.
  if (formOut.eventId) checkAndNotifyMainTaskProgress(formOut.eventId, createdBy);
  return formOut;
};

/**
 * Lista com paginação, busca e sort. `sort === "mostFields"` não é um campo
 * persistido (é a contagem de campos por form) — precisa buscar tudo,
 * ordenar em memória e paginar depois (mesmo padrão do "mostProjects" em
 * Discipline).
 */
export const listFormsService = async ({
  search = "",
  type = null,
  eventId = null,
  eventIds = null,
  ownerId = null,
  status = null,
  visibility = null,
  sort = null,
  needsAttention = null,
  page = 1,
  limit = 10,
  ids = null,
  editorId = null,
  withOpenRevision = null,
  visibleTo = null,
  publicOnly = null,
  ownerIdOrEventIds = null,
  workedBy = null,
  excludeId = null,
}: ListOpts): Promise<ListResult & { attentionTotal?: number }> => {
  const skip = (page - 1) * limit;

  // Forms do evento: "Em atenção" (ver formAttention.helper) precisa saber quais forms têm vínculo — 1 distinct
  // pro evento. Sem evento não há essa noção, e o filtro é ignorado.
  const isEventForms = type === "event" && !!eventId;
  const attention = isEventForms
    ? { linkedFormIds: await FormAssignmentRepository.findFormIdsWithAssignmentByEvent(eventId!) }
    : null;
  const baseOpts = { search, type, eventId, eventIds, ownerId, status, visibility, needsAttention: needsAttention ? attention : null, ids, editorId, withOpenRevision, visibleTo, publicOnly, ownerIdOrEventIds, workedBy, excludeId };

  const finish = async (pageItems: Form[], total: number) => {
    const enriched = await enrichForManagement(pageItems);
    return {
      items: isEventForms ? enriched.map((f) => ({ ...f, attentionReasons: getFormAttentionReasons(f) })) : enriched,
      total,
      page,
      limit,
      totalPages: Math.ceil(total / limit),
      // Total do evento em atenção, independente dos outros filtros
      attentionTotal: attention
        ? await FormRepository.count({ type, eventId, needsAttention: attention })
        : undefined,
    };
  };

  // "Mais respostas": a contagem não é campo do Form — ordena em memória, como "mostFields".
  if (sort === "most_responses") {
    const all = await FormRepository.findAllForComputedSort(baseOpts);
    const counts = await countResponsesByForms(all.map((f) => String(f._id)));
    const sorted = [...all].sort((a, b) => (counts.get(String(b._id)) ?? 0) - (counts.get(String(a._id)) ?? 0));
    return finish(sorted.slice(skip, skip + limit).map((f) => fmt<Form>(f)), sorted.length);
  }

  if (sort === "mostFields") {
    const all = await FormRepository.findAllForComputedSort(baseOpts);
    const sorted = [...all].sort((a, b) => countFormFields(b) - countFormFields(a));
    return finish(sorted.slice(skip, skip + limit).map((f) => fmt<Form>(f)), sorted.length);
  }

  const [rawItems, total] = await Promise.all([
    FormRepository.findPaged({ ...baseOpts, sort: sort ?? undefined, skip, limit }),
    FormRepository.count(baseOpts),
  ]);
  return finish(rawItems.map((f) => fmt<Form>(f)), total);
};

/**
 * Enriquece itens `type:"event"` com `eventName` — necessário nas listagens
 * cross-evento (`scope=project`/`all` de `listMyFormsService`, feed global
 * de `listRecentFormsService`), onde o cliente mistura forms de vários
 * eventos e não tem, como em `GET /events/:eventId/forms`, um único
 * contexto de evento já conhecido.
 */
const enrichWithEventNames = async <T extends { type: string; eventId?: string | null }>(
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
 * também alimentar `listMyFormsService` (RDN-3G): o card/coluna de
 * formulário `single` precisa mostrar o dono (id/name/avatar/role) e o
 * frontend precisa do id pra decidir `isOwner` (gate de ações e de
 * navegação pro Form Builder).
 */
const enrichWithCreatedBy = async <T extends { createdBy?: string | null }>(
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
type MyFormsScope = "individual" | "project" | "all" | "mine" | "public" | "worked";
type MyFormsCountScope = Exclude<MyFormsScope, "worked">;

type ListMyFormsOpts = {
  uid: string;
  scope?: MyFormsScope;
  search?: string;
  status?: string | null;
  sort?: string | null;
  page?: number;
  limit?: number;
  /**
   * Só se aplica a `scope: "project"` — restringe a forms `event` onde o
   * requester já participou de pelo menos uma edição (RDN Fase O, §3), não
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
const NO_MATCH_ID = "000000000000000000000000";

/**
 * Agrega os 3 escopos de "Meus Formulários" (RDN Fase G, 2.2):
 * - `individual`: exatamente `GET /forms` de hoje (`ownerId: uid, type: "single"`).
 * - `project`: forms `event` de todos os eventos em que o usuário é membro.
 * - `all`: a união do que o usuário vê — os próprios (qualquer status), os `event` dos eventos de que
 *   participa e os `visibility:"public"` + `status:"published"` de qualquer dono (ver `visibleTo` em FormRepository);
 *   nunca o rascunho público de terceiros fora dos seus eventos, nem `unlisted` de terceiros (só por link direto).
 * - `mine`: tudo de que é dono (avulso e de evento). `public`: o catálogo público de qualquer dono.
 * `counts` roda os 3 escopos em paralelo sempre, independente do `scope`
 * ativo, pro toggle de abas no frontend não precisar de 3 requisições — nunca
 * aplica `editedByMe` (é só um filtro extra da listagem ativa, não do badge).
 */
export const listMyFormsService = async ({
  uid,
  scope = "individual",
  search = "",
  status = null,
  sort = null,
  page = 1,
  limit = 10,
  editedByMe = false,
  editingNow = false,
  withOpenRevision = false,
  excludeFormId = null,
}: ListMyFormsOpts): Promise<ListResult & { counts: Record<MyFormsCountScope, number>; statusCounts: Record<"draft" | "published" | "archived" | "closed", number> }> => {
  const requesterOid = await resolveUserObjectId(uid);
  const ownerId = requesterOid ? String(requesterOid) : uid;
  const eventIds = requesterOid ? await findEventIdsForMember(requesterOid) : [];

  const scopedOpts: Record<MyFormsScope, ListOpts> = {
    individual: { type: "single", ownerId },
    project: { type: "event", eventIds, editorId: editedByMe ? ownerId : null },
    all: { visibleTo: { ownerId, eventIds } },
    mine: { ownerId },
    public: { publicOnly: true },
    worked: { workedBy: { ownerId, eventIds } },
  };

  const editingNowIds = editingNow ? (await getFormsEditingNowService(uid)).map((item) => item.formId) : null;
  const activeOpts: ListOpts = editingNowIds
    ? { ...scopedOpts[scope], ids: editingNowIds.length ? editingNowIds : [NO_MATCH_ID] }
    : scopedOpts[scope];

  const [activeResult, individualCount, projectCount, allCount, mineCount, publicCount, statusCounts] = await Promise.all([
    listFormsService({ ...activeOpts, search, status, sort, page, limit, withOpenRevision, excludeId: excludeFormId }),
    FormRepository.count({ type: "single", ownerId }),
    FormRepository.count({ type: "event", eventIds }),
    FormRepository.count({ visibleTo: { ownerId, eventIds } }),
    FormRepository.count({ ownerId }),
    FormRepository.count({ publicOnly: true }),
    // Só do escopo ativo e sem `status`/`search`: os chips de status mostram o total de cada status da aba.
    FormRepository.countByStatus({ ...scopedOpts[scope], needsAttention: null }),
  ]);

  const withEventNames = await enrichWithEventNames(activeResult.items);
  const items = await enrichWithCreatedBy(withEventNames as (Form & { createdBy?: string | null })[]);

  return {
    ...activeResult,
    items: items as unknown as Form[],
    counts: { individual: individualCount, project: projectCount, all: allCount, mine: mineCount, public: publicCount },
    statusCounts,
  };
};

const RECENT_FORMS_WINDOW_MS = 48 * 60 * 60 * 1000;

/**
 * Feed global de "editados recentemente" (RDN Fase O, §2) — cross-usuário e
 * cross-tipo. Janela fixa de 48h (`lastEditedAt`): fora dela, retorna vazio,
 * nunca relaxa o filtro pra preencher com forms mais antigos. Arquivados
 * sempre ficam de fora; privados só entram se `uid` for dono/criador/editor
 * do form (ver `FormRepository.findRecent`) — a exclusão de forms `event`
 * vinculados a um evento privado só dá pra fazer aqui, depois de saber quais
 * eventIds aparecem no resultado (a privacidade do evento "vaza" pro form
 * dentro dele).
 */
export const listRecentFormsService = async (limit = 10, uid?: string) => {
  const cutoff = new Date(Date.now() - RECENT_FORMS_WINDOW_MS);
  const userOid = await resolveUserObjectId(uid);
  const raw = await FormRepository.findRecent(cutoff, userOid);

  const candidateEventIds = [
    ...new Set(raw.filter((f: any) => f.type === "event" && f.eventId).map((f: any) => String(f.eventId))),
  ];
  const listedEventIds = await findListedEventIds(candidateEventIds);
  const visible = raw.filter((f: any) => f.type !== "event" || !f.eventId || listedEventIds.has(String(f.eventId)));
  const limited = visible.slice(0, limit);

  const createdByIds = [...new Set(limited.filter((f: any) => f.createdBy).map((f: any) => String(f.createdBy)))];
  const usersById = await userRepo.findUsersByIdsLean(createdByIds);

  const items = limited.map((f: any) => ({
    formId: String(f._id),
    title: f.title,
    type: f.type,
    status: f.status,
    eventId: f.eventId ? String(f.eventId) : undefined,
    fieldCount: countFormFields(f),
    lastEditedAt: new Date(f.updatedAt).toISOString(),
    formSnapshotUrl: withFormSnapshotUrl(f).formSnapshotUrl,
    createdBy: f.createdBy ? usersById.get(String(f.createdBy)) : undefined,
  }));
  return enrichWithEventNames(items as any);
};

/** Quantos forms mais recentes um folder de evento traz por padrão na sidebar de Importar Questões. */
const IMPORTABLE_EVENT_FORMS_PREVIEW_LIMIT = 5;

/** `Form` (+ eventName opcional) -> DTO leve usado pelas abas Recentes/Eventos da sidebar de Importar Questões. */
const toImportableFormItem = (f: Form & { eventName?: string }) => ({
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

/**
 * Aba "Recentes" da sidebar de Importar Questões — só forms que o requester
 * pode reutilizar: os próprios (`single`) + forms de eventos onde é membro
 * (`event`). Diferente do scope "all" de `listMyFormsService`: nunca inclui
 * form público de outro dono — é "meus formulários pra importar", não
 * "catálogo público".
 */
export const listImportableFormsService = async ({
  uid,
  search = "",
  page = 1,
  limit = 10,
  excludeFormId = null,
}: {
  uid: string;
  search?: string;
  page?: number;
  limit?: number;
  excludeFormId?: string | null;
}) => {
  const requesterOid = await resolveUserObjectId(uid);
  const ownerId = requesterOid ? String(requesterOid) : uid;
  const eventIds = requesterOid ? await findEventIdsForMember(requesterOid) : [];

  const result = await listFormsService({
    ownerIdOrEventIds: { ownerId, eventIds },
    search,
    page,
    limit,
    excludeId: excludeFormId,
  });

  const withEventNames = await enrichWithEventNames(result.items);
  return { ...result, items: withEventNames.map(toImportableFormItem) };
};

/**
 * Aba "Eventos" da sidebar de Importar Questões — pagina os EVENTOS do
 * usuário (reaproveita `getUserEventsPaginated`), cada um com um preview
 * capado de forms (mais recentes primeiro) + contagem total real (nunca
 * `forms.length` pós-corte, ver `findFormsPreview`). Evento sem nenhum form
 * ainda aparece, com `forms: []` — igual ao comportamento atual do
 * mock/card, não filtra "só eventos com form".
 */
export const listImportableEventFoldersService = async ({
  uid,
  search = "",
  page = 1,
  limit = 10,
  previewLimit = IMPORTABLE_EVENT_FORMS_PREVIEW_LIMIT,
  excludeFormId = null,
}: {
  uid: string;
  search?: string;
  page?: number;
  limit?: number;
  previewLimit?: number;
  excludeFormId?: string | null;
}) => {
  const eventsResult = await eventListingService.getUserEventsPaginated(uid, page, limit, { search });
  const eventIds = eventsResult.events.map((e) => e.id);
  const previewByEventId = await FormRepository.findFormsPreview(eventIds, previewLimit, excludeFormId);

  const folders = eventsResult.events.map((e) => {
    const preview = previewByEventId.get(e.id);
    const forms = (preview?.items ?? []).map((f: any) => toImportableFormItem(fmt<Form>(f)));
    return {
      eventId: e.id,
      eventName: e.name,
      eventImage: e.imageUrl ?? null,
      formsCount: preview?.total ?? 0,
      forms,
    };
  });

  return {
    items: folders,
    total: eventsResult.total,
    page: eventsResult.page,
    limit: eventsResult.limit,
    totalPages: eventsResult.totalPages,
  };
};

/**
 * Batch de "itens só" (seções/conteúdo) pra sidebar de Importar Questões —
 * nunca o form inteiro (sem settings/theme/header). Autorização (dono OU
 * membro do evento do form) é aplicada na própria query do repositório
 * (`findFormItemsForImport`), não aqui — combinada com `_id: {$in: ids}` na
 * mesma query, nunca um `$in` desacompanhado.
 */
export const listFormItemsForImportService = async (ids: string[], uid: string) => {
  const requesterOid = await resolveUserObjectId(uid);
  const ownerId = requesterOid ? String(requesterOid) : uid;
  const eventIds = requesterOid ? await findEventIdsForMember(requesterOid) : [];
  const raw = await FormRepository.findItemsForImport(ids, { ownerId, eventIds });
  return raw.map((f: any) => ({
    id: String(f._id),
    title: f.title,
    description: f.description,
    type: f.type,
    sections: f.sections ?? [],
    // Só usado hoje pela exportação Google Forms (header.title/.description
    // viram o título/descrição visíveis do form exportado, e o banner vira o
    // primeiro imageItem) — inofensivo pro painel de importação, que ignora
    // campos que não conhece.
    header: f.header,
  }));
};

export const getFormByIdService = async (id: string): Promise<Form> => {
  const found = await FormRepository.findById(id);
  if (!found) throw new NotFoundError("Formulário não encontrado.");
  return fmt(found);
};

/**
 * Escrita pelas rotas `/forms/:id` (editar/publicar/arquivar/restaurar/duplicar/deletar/aplicar template). Vale para
 * TODO tipo — o builder salva forms de evento por aqui também: `single` → dono; `event` → `canManageResources` no
 * evento; cópia de apresentação → ninguém (só os serviços da apresentação a ajustam). Ver `canEditForm`.
 */
export const assertCanEditForm = async (
  formId: string,
  requesterUid: string,
): Promise<Form> => {
  const form = await getFormByIdService(formId);
  const requesterOid = await resolveUserObjectId(requesterUid);
  if (!requesterOid || !(await canEditForm(form, { uid: requesterUid, userId: String(requesterOid) }))) {
    throw new ForbiddenError(
      form.type === "presentation"
        ? "Este formulário é a cópia usada numa apresentação — edite o original na biblioteca."
        : "Você não tem permissão para editar este formulário.",
    );
  }
  return form;
};

/**
 * Rotas genéricas `/forms/:id/*` com form de evento: mesma trava do `requireEventOpen` das rotas do evento —
 * evento encerrado/cancelado não aceita mudança nos formulários (sem isso, a rota genérica pulava a regra).
 */
export const assertFormEventOpen = async (form: Pick<Form, "type" | "eventId">): Promise<void> => {
  if (form.type !== "event" || !form.eventId) return;
  const event = await AcademicEventModel.findById(form.eventId).select({ status: 1 }).lean().exec();
  const status = (event as { status?: string } | null)?.status;
  if (isEventClosedStatus(status)) {
    const reason = status === "cancelled" ? "cancelado" : "encerrado";
    throw new ConflictError(`O evento foi ${reason} — não é possível alterar projetos, formulários ou disciplinas.`, "EVENT_CLOSED");
  }
};

/**
 * Leitura de form `single` com visibilidade — dono sempre acessa (qualquer
 * status). Um form `public`/`unlisted` só pode ser lido por outro autenticado
 * se também estiver `status: "published"` (modo somente-leitura, gate de
 * ações fica a cargo do frontend/dos demais endpoints) — rascunho de outro
 * dono nunca é retornado aqui, mesmo já marcado `public`/`unlisted` (autor
 * pode ter setado a visibilidade antes de publicar). `private` (ou
 * visibility ausente), rascunho de outro dono, e não-dono: 404, não 403 —
 * não vazamos a existência do form, mesmo padrão de `assertTemplatePermission`
 * (view). Form `event`: só membro do evento (mesma regra do Yjs). Cópia de apresentação: só quem vê a
 * apresentação (criador, participante, admin). Fora disso, 404 também.
 */
export const assertFormViewAccess = async (
  formId: string,
  requesterUid: string,
): Promise<Form> => {
  const form = await getFormByIdService(formId);
  const requesterOid = await resolveUserObjectId(requesterUid);

  if (form.type === "event") {
    const isMember =
      !!requesterOid &&
      !!form.eventId &&
      !!(await AcademicEventModel.exists({ _id: form.eventId, memberIds: requesterOid, isDeleted: { $ne: true } }));
    if (!isMember) throw new NotFoundError("Formulário não encontrado.");
    const [enriched] = await enrichWithProjects([form]);
    return enriched;
  }

  if (form.type === "presentation") {
    const link = await PresentationProjectModel.findOne({ formIds: form.id }).select("presentationId").lean().exec();
    if (!link) throw new NotFoundError("Formulário não encontrado.");
    try {
      await loadPresentationForActor(requesterUid, String(link.presentationId), "view");
    } catch {
      throw new NotFoundError("Formulário não encontrado.");
    }
    return form;
  }

  const isOwner = !!requesterOid && form.ownerId === String(requesterOid);
  if (isOwner) return form;

  const isPublicallyReadable =
    !!form.settings?.visibility && form.settings.visibility !== "private" && form.status === "published";
  if (isPublicallyReadable) return form;

  throw new NotFoundError("Formulário não encontrado.");
};

/**
 * Forms `event` só podem ser lidos/editados a partir do próprio evento a que
 * pertencem — sem isso, um organizador com `canManageResources` no evento A
 * poderia mexer num form do evento B só sabendo o id.
 */
export const assertEventFormOwnership = async (formId: string, eventId: string): Promise<Form> => {
  const form = await getFormByIdService(formId);
  if (form.type !== "event" || form.eventId !== eventId) {
    throw new NotFoundError("Formulário não encontrado neste evento.");
  }
  return form;
};

/**
 * Detail page (GET by id): mesma coisa que `assertEventFormOwnership`, mais
 * `recentActivity`. Separado do assert de ownership porque este último
 * também é usado nos caminhos de escrita (update/delete/publish/archive/
 * restore/duplicate), onde essa query extra seria desperdício.
 */
export const getFormDetailService = async (
  formId: string,
  eventId: string,
): Promise<
  Omit<Form, "sections"> & { sections: FormSectionSummaryDto[]; recentActivity: EventActivityLogEntry[] }
> => {
  const form = await assertEventFormOwnership(formId, eventId);
  const [enrichedForm] = await enrichForManagement([form]);
  const recentActivity = await getRecentActivityForResource(eventId, "formId", form.id);
  return {
    ...enrichedForm,
    sections: buildFormSectionSummaries(enrichedForm.sections),
    recentActivity,
    attentionReasons: getFormAttentionReasons({
      ...enrichedForm,
      sectionsCount: enrichedForm.sections?.length ?? 0,
    }),
  };
};

/**
 * Origem válida de duplicação (RDN de Formulários — "Reaproveitamento"):
 * form `event` do MESMO evento (duplicação lateral), OU form `single` cujo
 * dono é quem está duplicando (promoção pessoal → evento). Nunca um form
 * `event` de outro evento, nem um `single` de outro usuário.
 */
export const assertValidDuplicateSource = async (
  formId: string,
  eventId: string,
  requesterUid: string,
): Promise<Form> => {
  const form = await getFormByIdService(formId);
  if (form.type === "event" && form.eventId === eventId) return form;
  if (form.type === "single") {
    const requesterOid = await resolveUserObjectId(requesterUid);
    if (requesterOid && form.ownerId === String(requesterOid)) return form;
  }
  throw new NotFoundError("Formulário de origem não encontrado neste contexto.");
};

export const updateFormService = async (
  id: string,
  updates: Partial<Pick<IForm, "title" | "description" | "theme" | "header" | "scoring">> & {
    settings?: unknown;
    // Shape solto por design (mesmo padrão de `settings`) — a validação real
    // de estrutura é feita pelo schema Mongoose (`formSectionSchema`) no updateById.
    sections?: Record<string, unknown>[];
    formSnapshot?: { url: string; imageId: string | null; contentHash?: string | null; sourceHash?: string | null } | null;
  },
  updatedBy?: string,
): Promise<Form> => {
  const { settings: rawSettings, formSnapshot: rawSnapshot, ...rest } = updates;

  // Form de evento encerrado não aceita nenhuma edição. Fora isso, a estrutura só é editável em draft
  // (ver formStructureLock.helper.ts); metadados (título, descrição, tema, header, miniatura) passam
  // livres nos demais status.
  const lockCheck = await FormRepository.findByIdLean(id);
  if (lockCheck) {
    assertFormNotClosed(lockCheck.status, "editado");
    // Revisão aberta: estrutura, pontuação e configurações vão para o rascunho (PATCH …/revision) — gravar aqui
    // seria sobrescrito (ou se perderia) na publicação da revisão.
    if (lockCheck.revisionState && (rest.sections !== undefined || rest.scoring !== undefined || rawSettings !== undefined)) {
      throw new ConflictError(
        "Há uma revisão aberta deste formulário: altere perguntas, pontuação e configurações pela revisão.",
        "FORM_REVISION_OPEN",
      );
    }
    if (rest.sections !== undefined || rest.scoring !== undefined) assertFormStructureEditable(lockCheck.status);
  }

  // Remove de cada item de content os campos que não se aplicam ao seu
  // type/questionType (ex: grid/fileConfig vazios fora de contexto) — ver
  // normalizeFormContent.helper.ts.
  if (rest.sections) {
    rest.sections = normalizeFormSections(rest.sections);
  }
  recordFormEdit(id);
  const updatedByOid = await resolveUserObjectId(updatedBy);
  const payload: Partial<IForm> & { updatedBy?: typeof updatedByOid } = {
    ...rest,
    sections: rest.sections as IFormSection[] | undefined,
    updatedBy: updatedByOid,
  };

  // `settings` na edição é parcial e mescla sobre o settings ATUAL do form
  // (não sobre DEFAULT_FORM_SETTINGS) — só normaliza/re-consulta quando o
  // client de fato mandou o campo.
  if (Object.prototype.hasOwnProperty.call(updates, "settings")) {
    const current = await FormRepository.findById(id);
    if (!current) throw new NotFoundError("Formulário não encontrado.");
    payload.settings = normalizeFormSettings(
      rawSettings,
      (current.settings as IFormSettings) ?? DEFAULT_FORM_SETTINGS,
    );

    // Só as opções que mudam COMO a nota é calculada/agregada travam junto com a
    // estrutura; experiência, visibilidade e notificações seguem editáveis.
    if (
      isFormStructureLocked(current.status) &&
      pickScoringSettings(payload.settings) !== pickScoringSettings(current.settings as IFormSettings)
    ) {
      assertFormStructureEditable(current.status);
    }
  }

  // Ajusta a contagem de referência sempre que `formSnapshot` muda — mesmo
  // `resolveImageField` usado pra header/sections, não só o caso "novo vem de
  // temp/". Necessário pro restore de versão (`restoreFormVersionService`)
  // reapontar `Form.formSnapshot` pro asset (já permanente) da versão
  // restaurada: sem o compare incondicional old x new, o asset antigo (não
  // mais usado) ficava com `reference_count` preso pra sempre, e o asset
  // restaurado nunca ganhava a referência de volta.
  if (Object.prototype.hasOwnProperty.call(updates, "formSnapshot")) {
    const current = await FormRepository.findById(id);
    payload.formSnapshot = await resolveFormSnapshotField(
      current?.formSnapshot
        ? {
            url: current.formSnapshot.url,
            imageId: current.formSnapshot.imageId ?? null,
            contentHash: current.formSnapshot.contentHash ?? null,
            sourceHash: current.formSnapshot.sourceHash ?? null,
          }
        : null,
      rawSnapshot ?? null,
    );
  }

  // header é mandado inteiro em todo autosave (título/descrição inclusos) —
  // só mexe em Cloudinary quando bannerImageId/imageReferenceImageId de fato
  // mudam (resolveHeaderImageField compara antigo x novo internamente).
  if (rest.header) {
    const current = await FormRepository.findById(id);
    const oldHeader = current?.header;

    const [banner, imageReference] = await Promise.all([
      resolveImageField(
        oldHeader?.bannerUrl,
        oldHeader?.bannerImageId,
        rest.header.bannerUrl,
        rest.header.bannerImageId,
        "form-banner",
        "banner do form",
      ),
      resolveImageField(
        oldHeader?.imageReferenceUrl,
        oldHeader?.imageReferenceImageId,
        rest.header.imageReferenceUrl,
        rest.header.imageReferenceImageId,
        "form-reference",
        "imagem de referência do form",
      ),
    ]);

    payload.header = {
      ...rest.header,
      bannerUrl: banner.url,
      bannerImageId: banner.imageId,
      imageReferenceUrl: imageReference.url,
      imageReferenceImageId: imageReference.imageId,
    };
  }

  // sections só chega aqui pra forms type:"single" (type:"event" persiste a
  // árvore via Yjs — ver formYjsPersistence.ts, caminho de escrita separado
  // que não passa por updateFormService). Percorre a árvore movendo/limpando
  // imagens de seção/pergunta/opção — mesmo princípio de resolveImageField,
  // casado por id em vez de campo único.
  if (rest.sections) {
    const current = await FormRepository.findById(id);
    payload.sections = (await syncSectionImages(
      rest.sections,
      current?.sections as IFormSection[] | undefined,
    )) as unknown as IFormSection[];
  }

  const updated = await FormRepository.updateById(id, payload);
  if (!updated) throw new NotFoundError("Formulário não encontrado.");

  // Acumula quem editou via PATCH REST — mesmo mecanismo usado pelo servidor
  // Yjs (forms type:"event"), aqui cobrindo autosave de forms type:"single"
  // (RDN Fase O §3: editorIds precisa refletir qualquer editor histórico,
  // não só quem editou via colaboração em tempo real).
  if (updatedByOid) {
    await FormRepository.addEditors(id, [updatedByOid]);
  }

  const formOut = fmt<Form>(updated);
  notifyFormChange(formOut, updatedBy, "form_updated", "form-updated", `Formulário ${bold(formOut.title)} foi atualizado.`);
  return formOut;
};

/**
 * Mover para a lixeira (soft delete com prazo de purga). A exclusão definitiva só existe pela lixeira
 * (`formBin.service` → `purgeForms`), que libera assets e versões.
 */
export const deleteFormService = async (
  id: string,
  deletedBy?: string,
  opts?: { skipActivity?: boolean },
): Promise<Form | null> => {
  const current = await FormRepository.findByIdLean(id);
  if (current) assertFormNotClosed(current.status, "excluído");
  if (current) assertNoOpenRevision(current, "excluir");
  await assertFormNotLinkedToPublishedProject(id, "excluir");
  await assertFormHasNoStartedEvaluations(id);

  const deletedByOid = await resolveUserObjectId(deletedBy);
  const deleted = await FormRepository.softDeleteById(id, deletedByOid);
  if (!deleted) throw new NotFoundError("Formulário não encontrado.");

  // Mesmo em soft delete, os vínculos precisam ser rompidos de verdade — se
  // o form for restaurado depois, os vínculos têm que ser refeitos do zero.
  await FormAssignmentService.cascadeUnlinkFormAssignmentsByForm(id);

  const formOut = fmt<Form>(deleted);
  notifyFormChange(formOut, deletedBy, "form_deleted", "form-deleted", `Formulário ${bold(formOut.title)} foi movido para a lixeira.`, opts);
  return formOut;
};

/**
 * Remoção interna imediata, sem passar pela lixeira — só para forms que o próprio sistema criou e precisa descartar
 * (rascunho de importação que falhou, cópia de apresentação que deixou de ser usada). Mesmas travas do delete comum;
 * libera assets e versões via `purgeForms`. Nunca exposta como rota.
 */
export const hardDeleteFormService = async (
  id: string,
  deletedBy?: string,
  opts?: { skipActivity?: boolean },
): Promise<void> => {
  const current = await FormRepository.findByIdLean(id);
  if (!current) return;
  assertFormNotClosed(current.status, "excluído");
  assertNoOpenRevision(current, "excluir");
  await assertFormNotLinkedToPublishedProject(id, "excluir");
  await assertFormHasNoStartedEvaluations(id);

  const purgeable = await FormBinRepository.findForPurgeById(id);
  if (!purgeable) return;

  // Rompe FormAssignments/ProjectSessionAssignments deste form — sem isso ficariam apontando para um form que não existe mais
  await FormAssignmentService.cascadeUnlinkFormAssignmentsByForm(id);
  await purgeForms([purgeable]);

  const formOut = fmt<Form>(current);
  notifyFormChange(formOut, deletedBy, "form_deleted", "form-deleted", `Formulário ${bold(formOut.title)} foi removido.`, opts);
};

/**
 * Bulk-delete — mesmo padrão de `deleteManyDisciplinesService`: loop
 * sequencial não-transacional (item com erro não aborta o lote), 1 endpoint
 * só (sem o frontend chamar o delete singular em loop). Cada id passa por
 * `assertEventFormOwnership`. Activity: cada item emite seu socket
 * individual, mas SKIPA a EventActivity individual — no fim do lote, 1 única
 * linha resume tudo.
 */
export type DeleteManyFormsResult = {
  deleted: string[];
  failed: { id: string; reason: string }[];
};

export const deleteManyFormsService = async (
  ids: string[],
  eventId: string,
  deletedBy?: string,
): Promise<DeleteManyFormsResult> => {
  const deleted: string[] = [];
  const failed: { id: string; reason: string }[] = [];

  for (const id of ids) {
    try {
      await assertEventFormOwnership(id, eventId);
      await deleteFormService(id, deletedBy, { skipActivity: true });
      deleted.push(id);
    } catch (err: any) {
      failed.push({ id, reason: userSafeMessage(err, "Erro ao remover formulário") });
    }
  }

  if (deleted.length > 0) {
    await recordBulkActivity(
      eventId,
      deletedBy,
      "form-deleted",
      "form",
      buildBulkActivityMessage(deleted.length, "formulário", "formulários", "removido", "removidos"),
    );
  }

  return { deleted, failed };
};

/**
 * Duplica um form — sempre cópia independente, nunca vínculo vivo.
 * `targetType`/`targetEventId`/`targetOwnerId` definem o contexto de destino
 * (determinado pelo router que chamou, nunca pelo body do client).
 * `single` forms podem ser copiados em qualquer status exceto `archived`.
 * `presentation`: cópia sem dono nem evento, sempre privada — pertence ao projeto da
 * apresentação que a referencia em `formIds` (nunca aparece na biblioteca).
 */
export const duplicateFormService = async (
  id: string,
  target: { type: "single" | "event" | "presentation"; eventId?: string | null; ownerId?: string | null },
  title: string | undefined,
  createdBy?: string | null,
  opts?: { skipActivity?: boolean },
): Promise<Form> => {
  const source = await FormRepository.findByIdLean(id);
  if (!source) throw new NotFoundError("Formulário não encontrado.");
  if (source.status === "archived") {
    throw new ConflictError("Formulário arquivado não pode ser usado como origem de cópia.");
  }

  const createdByOid = await resolveUserObjectId(createdBy);
  const ownerOid = target.type === "single" ? await resolveUserObjectId(target.ownerId) : null;

  // Referencia (não clona mais) cada asset do Cloudinary usado pelo form de
  // origem — a cópia aponta pros mesmos `imageId`s, com `reference_count`
  // incrementado (ver AssetService). Excluir a imagem (ou o form) de um
  // lado só decrementa a contagem, nunca apaga o Cloudinary enquanto o
  // outro lado (original ou cópia) ainda referenciar.
  const [duplicatedSections, header, duplicatedSnapshot] = await Promise.all([
    referenceSectionImages(source.sections as IFormSection[] | undefined),
    source.header ? referenceHeaderImages<IFormHeader>(source.header) : undefined,
    referenceSingleImage(source.formSnapshot, "form-screenshot"),
  ]);

  const created = await FormRepository.create({
    title: title ?? `${source.title} (cópia)`,
    description: source.description ?? "",
    sections: duplicatedSections,
    theme: source.theme,
    settings: target.type === "presentation" ? ({ ...source.settings, visibility: "private" } as typeof source.settings) : source.settings,
    scoring: source.scoring,
    header,
    // `referenceSingleImage` só retorna url/imageId — reanexa o `contentHash`
    // do original (mesmo asset, mesmo conteúdo) pra manter o dedupe de
    // screenshot funcionando na cópia (`resolveFormSnapshotField`).
    formSnapshot: duplicatedSnapshot
      ? { ...duplicatedSnapshot, contentHash: source.formSnapshot?.contentHash ?? null }
      : null,
    type: target.type,
    eventId: target.type === "event" && target.eventId ? new Types.ObjectId(target.eventId) : null,
    ownerId: ownerOid,
    originFormId: source._id,
    isPublished: false,
    status: "draft",
    createdBy: createdByOid,
  });

  const formOut = fmt<Form>(created);
  notifyFormChange(formOut, createdBy, "form_created", "form-duplicated", `Formulário ${bold(formOut.title)} foi criado por duplicação.`, opts);
  // forms (EventMainTask) pode ter virado true com essa duplicação — só se for form de evento.
  if (formOut.eventId) checkAndNotifyMainTaskProgress(formOut.eventId, createdBy);
  return formOut;
};

/**
 * O que um form precisa para ir ao ar — vale para publicar e para publicar uma REVISÃO (o rascunho passa pelas mesmas
 * regras: o avaliador nunca recebe uma estrutura que a publicação normal recusaria).
 */
export const assertFormPublishable = (form: { sections?: IFormSection[] | null; settings?: { evaluation?: { scoringMode?: string } | null } | null }): void => {
  if (!form.sections || form.sections.length === 0) {
    throw new BadRequestError("Formulário precisa de ao menos 1 seção para ser publicado.");
  }

  // Regras de resposta incoerentes (min > max, regex inválida...) não podem ir para o ar: o respondente ficaria
  // sem como responder ou com uma regra que nunca vale.
  const configIssues = collectQuestionConfigIssues(
    form.sections.flatMap((section) => section.content.filter((content) => content.type === "question")) as ConfigIssueQuestion[],
  );
  if (configIssues.length > 0) {
    throw new BadRequestError(`Corrija a configuração das perguntas antes de publicar: ${configIssues.join(" ")}`);
  }

  // Lógica condicional que aponta para pergunta/seção inexistente ou que volta no fluxo nunca decidiria nada de verdade.
  const flowIssues = collectFormFlowIssues(form.sections as unknown as FlowIssueSection[]);
  if (flowIssues.length > 0) {
    throw new BadRequestError(`Corrija a lógica condicional antes de publicar: ${flowIssues.join(" ")}`);
  }

  // Pergunta automática de escolha/grade sem nenhum ponto nas opções/células: toda resposta valeria 0.
  if (form.settings?.evaluation?.scoringMode === "enabled") {
    const scoringIssues = collectAutoScoringIssues(form.sections as unknown as AutoScoringIssueSection[]);
    if (scoringIssues.length > 0) {
      throw new BadRequestError(
        `Defina os pontos das opções/células antes de publicar. Perguntas com pontuação automática sem pontos: ${scoringIssues.join(", ")}.`,
      );
    }
    // Pesos que não fecham (ex.: pergunta movida sem redistribuir): a nota sairia distorcida entre seções/perguntas.
    const weightIssues = collectWeightDistributionIssues(
      form.sections as unknown as Parameters<typeof collectWeightDistributionIssues>[0],
      resolveMaxScore(form as Parameters<typeof resolveMaxScore>[0]),
    );
    if (weightIssues.length > 0) {
      throw new BadRequestError(`Ajuste a pontuação antes de publicar: ${weightIssues.join(" ")}`);
    }
  }
};

/** `draft → published`. Exige pelo menos 1 seção. */
export const publishFormService = async (
  id: string,
  actorId?: string | null,
  opts?: { skipActivity?: boolean },
): Promise<Form> => {
  // A árvore de forms type:"event" persiste via Yjs com debounce de 2s: grava o que ainda
  // está pendente ANTES de checar seções e de travar a estrutura, senão a última edição
  // seria descartada pela trava (e "ao menos 1 seção" olharia um estado velho).
  await flushActiveFormDoc(id);

  const form = await FormRepository.findById(id);
  if (!form) throw new NotFoundError("Formulário não encontrado.");
  if (form.status !== "draft") {
    throw new ConflictError("Só é possível publicar um formulário em draft.");
  }
  assertFormPublishable(form);

  const actorOid = await resolveUserObjectId(actorId);
  const updated = await FormRepository.updateById(id, {
    status: "published",
    isPublished: true,
    publishedBy: actorOid,
  });
  if (!updated) throw new NotFoundError("Formulário não encontrado.");
  syncFormDocLock(id, "published");
  const formOut = fmt<Form>(updated);
  notifyFormChange(formOut, actorId, "form_published", "form-published", `Formulário ${bold(formOut.title)} foi publicado.`, opts);
  return formOut;
};

/**
 * `published → draft`. Reabre edição estrutural e para de aceitar novas
 * respostas — respostas já recebidas são preservadas (não são apagadas nem
 * tocadas aqui). Forms `type: "event"` ficam bloqueados enquanto estiverem
 * vinculados (via FormAssignment) a um Project já publicado — o mesmo motivo
 * pelo qual publishProjectService exige todo form vinculado já publicado
 * (RDN de publicação, ver plano); despublicar o projeto primeiro libera o
 * form. Forms `type: "single"` não têm essa restrição (não vinculados a
 * projeto).
 */
export const unpublishFormService = async (id: string, actorId?: string | null): Promise<Form> => {
  const form = await FormRepository.findById(id);
  if (!form) throw new NotFoundError("Formulário não encontrado.");
  assertFormNotClosed(form.status, "despublicado");
  if (form.status !== "published") {
    throw new ConflictError("Só é possível despublicar um formulário publicado.");
  }

  if (form.type === "event") await assertFormNotLinkedToPublishedProject(id, "despublicar");
  assertNoOpenRevision(form, "despublicar");

  const updated = await FormRepository.updateById(id, {
    status: "draft",
    isPublished: false,
    publishedBy: null,
  });
  if (!updated) throw new NotFoundError("Formulário não encontrado.");
  syncFormDocLock(id, "draft");
  const formOut = fmt<Form>(updated);
  notifyFormChange(formOut, actorId, "form_unpublished", "form-unpublished", `Formulário ${bold(formOut.title)} foi despublicado.`);
  return formOut;
};

/**
 * `draft | published → archived`. Tira o form das listagens ativas sem excluir: respostas preservadas, não aceita
 * novos preenchimentos. Desarquivar sempre volta para `draft` (ver restoreFormService).
 */
export const archiveFormService = async (
  id: string,
  actorId?: string | null,
  opts?: { skipActivity?: boolean },
): Promise<Form> => {
  const form = await FormRepository.findById(id);
  if (!form) throw new NotFoundError("Formulário não encontrado.");
  assertFormNotClosed(form.status, "arquivado");
  if (form.status !== "published" && form.status !== "draft") {
    throw new ConflictError("Este formulário já está arquivado.");
  }
  await assertFormNotLinkedToPublishedProject(id, "arquivar");
  assertNoOpenRevision(form, "arquivar");

  const updated = await FormRepository.updateById(id, {
    status: "archived",
    isPublished: false,
  });
  if (!updated) throw new NotFoundError("Formulário não encontrado.");
  syncFormDocLock(id, "archived");
  const formOut = fmt<Form>(updated);
  notifyFormChange(formOut, actorId, "form_archived", "form-archived", `Formulário ${bold(formOut.title)} foi arquivado.`, opts);
  return formOut;
};

export type ArchiveManyFormsResult = {
  archived: string[];
  failed: { id: string; reason: string }[];
};

/** Bulk-archive — mesmo padrão de `deleteManyFormsService` (1 endpoint, 1 activity resumida no fim). */
export const archiveManyFormsService = async (
  ids: string[],
  eventId: string,
  actorId?: string | null,
): Promise<ArchiveManyFormsResult> => {
  const archived: string[] = [];
  const failed: { id: string; reason: string }[] = [];

  for (const id of ids) {
    try {
      await assertEventFormOwnership(id, eventId);
      await archiveFormService(id, actorId, { skipActivity: true });
      archived.push(id);
    } catch (err: any) {
      failed.push({ id, reason: userSafeMessage(err, "Erro ao arquivar formulário") });
    }
  }

  if (archived.length > 0) {
    await recordBulkActivity(
      eventId,
      actorId,
      "form-archived",
      "form",
      buildBulkActivityMessage(archived.length, "formulário", "formulários", "arquivado", "arquivados"),
    );
  }

  return { archived, failed };
};

export type PublishManyFormsResult = {
  published: string[];
  failed: { id: string; reason: string }[];
};

/**
 * Bulk-publish — mesmo padrão de `archiveManyFormsService`: cada id passa pelas MESMAS regras do
 * publish singular (draft + ao menos 1 seção) e falha isoladamente, sem abortar o lote; 1 única
 * EventActivity resume os publicados (cada form ainda emite seu socket individual).
 */
export const publishManyFormsService = async (
  ids: string[],
  eventId: string,
  actorId?: string | null,
): Promise<PublishManyFormsResult> => {
  const published: string[] = [];
  const failed: { id: string; reason: string }[] = [];

  for (const id of ids) {
    try {
      await assertEventFormOwnership(id, eventId);
      await publishFormService(id, actorId, { skipActivity: true });
      published.push(id);
    } catch (err: any) {
      failed.push({ id, reason: userSafeMessage(err, "Erro ao publicar formulário") });
    }
  }

  if (published.length > 0) {
    await recordBulkActivity(
      eventId,
      actorId,
      "form-published",
      "form",
      buildBulkActivityMessage(published.length, "formulário", "formulários", "publicado", "publicados"),
    );
  }

  return { published, failed };
};

/**
 * Chamado no encerramento do evento, ANTES da transição pra `completed` — passa todos os forms `event`
 * publicados do evento para `closed`: foram usados nas avaliações e não mudam mais (nem editar, arquivar ou
 * excluir). Respostas preservadas. Forms em `draft` ficam de fora; é idempotente (só pega os `published`).
 * Só emite o socket de cada form — o encerramento do evento já registra a activity.
 */
export const closePublishedEventFormsService = async (eventId: string): Promise<string[]> => {
  const forms = await FormRepository.findAllForComputedSort({ eventId, type: "event", status: "published" });
  const closed: string[] = [];

  for (const form of forms) {
    const id = String((form as any)._id);
    // Revisão aberta no encerramento: o evento acabou, o rascunho nunca vai ao ar — descarta (libera pausa e imagens).
    if ((form as any).revisionState) await releaseFormRevision(id);
    const updated = await FormRepository.updateById(id, { status: "closed", isPublished: false });
    if (!updated) continue;
    syncFormDocLock(id, "closed");
    const formOut = fmt<Form>(updated);
    notifyFormChange(formOut, null, "form_updated", "form-updated", `Formulário ${bold(formOut.title)} foi encerrado.`, { skipActivity: true });
    closed.push(id);
  }

  return closed;
};

/** `archived → draft`. Nunca volta direto pra `published`. */
export const restoreFormService = async (
  id: string,
  actorId?: string | null,
  opts?: { skipActivity?: boolean },
): Promise<Form> => {
  const form = await FormRepository.findById(id);
  if (!form) throw new NotFoundError("Formulário não encontrado.");
  if (form.status !== "archived") {
    throw new ConflictError("Só é possível restaurar um formulário arquivado.");
  }

  const updated = await FormRepository.updateById(id, {
    status: "draft",
    isPublished: false,
  });
  if (!updated) throw new NotFoundError("Formulário não encontrado.");
  syncFormDocLock(id, "draft");
  const formOut = fmt<Form>(updated);
  notifyFormChange(formOut, actorId, "form_restored", "form-restored", `Formulário ${bold(formOut.title)} foi restaurado para rascunho.`, opts);
  return formOut;
};

export type RestoreManyFormsResult = {
  restored: string[];
  failed: { id: string; reason: string }[];
};

// Desarquivar em lote no evento — mesmo padrão de `archiveManyFormsService`: cada id passa pelas regras do
// restore singular e falha isolado; 1 activity resumida no fim.
export const restoreManyFormsService = async (
  ids: string[],
  eventId: string,
  actorId?: string | null,
): Promise<RestoreManyFormsResult> => {
  const restored: string[] = [];
  const failed: { id: string; reason: string }[] = [];

  for (const id of ids) {
    try {
      await assertEventFormOwnership(id, eventId);
      await restoreFormService(id, actorId, { skipActivity: true });
      restored.push(id);
    } catch (err: any) {
      failed.push({ id, reason: userSafeMessage(err, "Erro ao desarquivar formulário") });
    }
  }

  if (restored.length > 0) {
    await recordBulkActivity(
      eventId,
      actorId,
      "form-restored",
      "form",
      buildBulkActivityMessage(restored.length, "formulário", "formulários", "desarquivado", "desarquivados"),
    );
  }

  return { restored, failed };
};

// Desarquivar em lote na biblioteca — só forms individuais que o usuário edita. Form de evento continua
// pela rota do evento (canManageResources + evento aberto), igual ao restore singular.
export const restoreManyMyFormsService = async (
  ids: string[],
  actorId: string,
): Promise<RestoreManyFormsResult> => {
  const restored: string[] = [];
  const failed: { id: string; reason: string }[] = [];

  for (const id of ids) {
    try {
      const form = await assertCanEditForm(id, actorId);
      if (form.type !== "single") throw new ForbiddenError("Restaure este formulário pela página do evento.");
      await restoreFormService(id, actorId);
      restored.push(id);
    } catch (err: any) {
      failed.push({ id, reason: userSafeMessage(err, "Erro ao desarquivar formulário") });
    }
  }

  return { restored, failed };
};

const generateViewToken = () => crypto.randomBytes(32).toString("hex");

/**
 * Link de visualização — só forms `type:"single"` (RDN-3M §6). Get-or-create:
 * se já existe `viewToken`, retorna o mesmo (idempotente); senão gera e persiste.
 */
export const getOrCreateViewLinkService = async (id: string, requesterUid: string): Promise<string> => {
  const form = await assertCanEditForm(id, requesterUid);
  if (form.type !== "single") {
    throw new BadRequestError("Link de visualização só é suportado para formulários individuais.");
  }
  if (form.viewToken) return form.viewToken;

  const viewToken = generateViewToken();
  const updated = await FormRepository.updateById(id, { viewToken });
  if (!updated) throw new NotFoundError("Formulário não encontrado.");
  return viewToken;
};

/** Sempre gera um token novo, mesmo se já existir um (invalida o link anterior). */
export const regenerateViewLinkService = async (id: string, requesterUid: string): Promise<string> => {
  const form = await assertCanEditForm(id, requesterUid);
  if (form.type !== "single") {
    throw new BadRequestError("Link de visualização só é suportado para formulários individuais.");
  }
  const viewToken = generateViewToken();
  const updated = await FormRepository.updateById(id, { viewToken });
  if (!updated) throw new NotFoundError("Formulário não encontrado.");
  return viewToken;
};

export const revokeViewLinkService = async (id: string, requesterUid: string): Promise<void> => {
  await assertCanEditForm(id, requesterUid);
  const updated = await FormRepository.unsetViewToken(id);
  if (!updated) throw new NotFoundError("Formulário não encontrado.");
};

/** Resolve um form pelo `viewToken` — qualquer status, autenticado, sem checar dono (RDN-3M §6). */
export const getFormByViewTokenService = async (viewToken: string): Promise<Form> => {
  const found = await FormRepository.findByViewToken(viewToken);
  if (!found) throw new NotFoundError("Link de visualização não encontrado.");
  const [enriched] = await enrichWithCreatedBy([fmt(found) as Form & { createdBy?: string | null }]);
  return enriched as Form;
};

export type AttachToEventResult = {
  eventId: string;
  status: "created" | "forbidden" | "not_found";
  form?: Form;
};

/**
 * Vincula um form individual (`single`) do próprio requester a N eventos —
 * cria, para cada evento, uma cópia independente `type:"event"` (mesmo
 * mecanismo de `duplicateFormService`, nunca vínculo vivo). Tolerante a
 * falha parcial: um evento sem permissão/inexistente não derruba os demais,
 * o chamador recebe o resultado por evento (RDN Fase G, 2.6).
 */
export const attachFormToEventsService = async (
  formId: string,
  eventIds: string[],
  requesterUid: string,
): Promise<AttachToEventResult[]> => {
  await assertCanEditForm(formId, requesterUid);

  return Promise.all(
    eventIds.map(async (eventId): Promise<AttachToEventResult> => {
      const event = await getEventWithMembers(eventId);
      if (!event) return { eventId, status: "not_found" };
      if (!checkEventPermission(event, requesterUid, "canManageResources")) {
        return { eventId, status: "forbidden" };
      }
      const form = await duplicateFormService(formId, { type: "event", eventId }, undefined, requesterUid);
      return { eventId, status: "created", form };
    }),
  );
};

/** Forms com status "draft", qualquer tipo/dono — usado por `getFormBuilderStatsService` (openDraftsCount), que é global ("de qualquer avaliador"), diferente de `getFormsUserStatsService` (escopado ao usuário). */
const countDraftForms = () => FormRepository.count({ status: "draft" });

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
const isFormRelatedToUser = (form: PresenceAccessForm, userId: string): boolean =>
  String(form.ownerId) === userId ||
  String(form.createdBy) === userId ||
  (form.editorIds ?? []).some((id) => String(id) === userId);

/**
 * Quem pode ver quem está editando um form: quem tem relação com ele (dono/criador/editor) e, se for form de
 * evento, continua membro do evento — mesma regra das listas de Meus Formulários / Recursos do evento.
 */
const loadPresenceAccess = async (uid: string, formIds: string[]) => {
  const ids = [...new Set(formIds.filter((id) => Types.ObjectId.isValid(id)))].slice(0, PRESENCE_MAX_IDS);
  const userOid = ids.length ? await resolveUserObjectId(uid) : null;
  if (!userOid) return { userId: null, forms: [] as PresenceAccessForm[], memberEvents: new Set<string>() };
  const [forms, memberEventIds] = await Promise.all([
    FormRepository.findPresenceAccess(ids),
    findEventIdsForMember(userOid),
  ]);
  return { userId: String(userOid), forms, memberEvents: new Set(memberEventIds) };
};

const isEventFormOfMember = (form: PresenceAccessForm, memberEvents: Set<string>): boolean =>
  form.type === "event" && !!form.eventId && memberEvents.has(String(form.eventId));

/** Ids (dentre `formIds`) cuja presença o usuário pode ver. Usado pelo REST e pela assinatura via socket. */
export const filterPresenceVisibleFormIds = async (uid: string, formIds: string[]): Promise<string[]> => {
  const { userId, forms, memberEvents } = await loadPresenceAccess(uid, formIds);
  if (!userId) return [];
  return forms
    .filter((form) =>
      form.type === "event" ? isEventFormOfMember(form, memberEvents) : isFormRelatedToUser(form, userId),
    )
    .map((form) => String(form._id));
};

/** GET /forms/presence — `{ [formId]: actors[] }` só dos forms visíveis ao usuário. */
export const getFormsPresenceService = async (uid: string, formIds: string[]) => {
  const visible = await filterPresenceVisibleFormIds(uid, formIds);
  return Object.fromEntries(visible.map((id) => [id, formBuilderPresenceStore.getActors(id)]));
};

/** GET /forms/presence/editing-now — forms que o usuário editou e que têm OUTRAS pessoas editando agora. */
export const getFormsEditingNowService = async (uid: string): Promise<FormEditingNowItem[]> => {
  const activeIds = formBuilderPresenceStore.getActiveFormIds();
  if (activeIds.length === 0) return [];
  const { userId, forms, memberEvents } = await loadPresenceAccess(uid, activeIds);
  if (!userId) return [];
  return forms
    .filter(
      (form) =>
        isFormRelatedToUser(form, userId) && (form.type !== "event" || isEventFormOfMember(form, memberEvents)),
    )
    .map((form) => ({
      formId: String(form._id),
      title: form.title,
      type: form.type,
      eventId: form.eventId ? String(form.eventId) : null,
      actors: formBuilderPresenceStore.getActors(String(form._id)).filter((actor) => actor.id !== userId),
    }))
    .filter((item) => item.actors.length > 0);
};

export const getFormBuilderStatsService = async (_uid: string) => {
  const sevenDaysAgo = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000);

  const [openDraftsCount, popularTemplatesThisWeekCount] = await Promise.all([
    countDraftForms(),
    FormTemplateRepository.countRecentlyUsed(sevenDaysAgo),
  ]);

  return {
    buildingNowCount: formBuilderPresenceStore.getActiveFormsCount(),
    openDraftsCount,
    popularTemplatesThisWeekCount,
  };
};

const OVERVIEW_WINDOW_DAYS = 14;
const OVERVIEW_STALE_DRAFT_DAYS = 14;
const OVERVIEW_TIMEZONE = "America/Sao_Paulo";
const DAY_MS = 24 * 60 * 60 * 1000;

const toDayKey = (date: Date) => date.toLocaleDateString("en-CA", { timeZone: OVERVIEW_TIMEZONE });
const toPercent = ({ completed, eligible }: { completed: number; eligible: number }) =>
  eligible > 0 ? Math.round((completed / eligible) * 100) : null;

/**
 * Painel da FormsOverviewPage ("Meus Formulários") — escopado ao usuário autenticado, cobrindo os dois
 * tipos de form que ele "possui": `single` (`ownerId` = ele) e `event` (dos eventos em que é membro —
 * mesmo critério de `listMyFormsService`/`counts.project`).
 *
 * "Respostas" = avaliações concluídas dos forms `event` (forms `single` não têm avaliações).
 * Taxa de resposta = concluídas / elegíveis (tudo que já abriu: exclui agendadas); `deltaPoints` compara
 * a atividade dos últimos 14 dias com os 14 anteriores (`null` se alguma janela não teve avaliações).
 * "Precisam de atenção" = forms `event` publicados sem nenhuma resposta + rascunhos parados há 14+ dias.
 */
export const getFormsOverviewService = async (uid: string) => {
  const requesterOid = await resolveUserObjectId(uid);
  const eventIds = requesterOid ? await findEventIdsForMember(requesterOid) : [];
  const now = Date.now();
  const currentStart = new Date(now - OVERVIEW_WINDOW_DAYS * DAY_MS);
  const previousStart = new Date(now - 2 * OVERVIEW_WINDOW_DAYS * DAY_MS);

  const counts = await FormRepository.aggregateOverview(
    requesterOid,
    eventIds,
    new Date(now - 7 * DAY_MS),
    new Date(now - OVERVIEW_STALE_DRAFT_DAYS * DAY_MS),
  );
  const responses = await EvaluationsRepository.aggregateResponsesSummaryByForms(
    counts.eventFormIds,
    currentStart,
    previousStart,
    OVERVIEW_TIMEZONE,
  );

  const answered = new Set(responses.completedFormIds);
  const withoutResponses = counts.publishedEventFormIds.filter((id) => !answered.has(id)).length;
  const countByDay = new Map(responses.daily.map((d) => [d.day, d.count]));
  const daily = Array.from({ length: OVERVIEW_WINDOW_DAYS }, (_, i) =>
    countByDay.get(toDayKey(new Date(now - (OVERVIEW_WINDOW_DAYS - 1 - i) * DAY_MS))) ?? 0,
  );
  const rate = toPercent(responses.totals);
  const currentRate = toPercent(responses.current);
  const previousRate = toPercent(responses.previous);

  return {
    forms: {
      published: counts.published,
      drafts: counts.drafts,
      archived: counts.archived,
      closed: counts.closed,
      total: counts.published + counts.drafts + counts.archived + counts.closed,
      publishedThisWeek: counts.publishedSinceWeekAgo,
    },
    responses: {
      total: responses.totals.completed,
      periodDays: OVERVIEW_WINDOW_DAYS,
      currentPeriod: responses.current.completed,
      previousPeriod: responses.previous.completed,
      daily,
    },
    responseRate: {
      percent: rate,
      deltaPoints: currentRate !== null && previousRate !== null ? currentRate - previousRate : null,
    },
    attention: {
      total: withoutResponses + counts.staleDrafts,
      withoutResponses,
      staleDrafts: counts.staleDrafts,
      staleDraftDays: OVERVIEW_STALE_DRAFT_DAYS,
    },
  };
};

export const FormService = {
  createFormService,
  listFormsService,
  listMyFormsService,
  listRecentFormsService,
  listImportableFormsService,
  listImportableEventFoldersService,
  listFormItemsForImportService,
  getFormByIdService,
  assertCanEditForm,
  assertFormEventOpen,
  assertFormViewAccess,
  assertEventFormOwnership,
  getFormDetailService,
  assertValidDuplicateSource,
  updateFormService,
  deleteFormService,
  hardDeleteFormService,
  deleteManyFormsService,
  duplicateFormService,
  publishFormService,
  publishManyFormsService,
  unpublishFormService,
  archiveFormService,
  archiveManyFormsService,
  restoreFormService,
  restoreManyFormsService,
  restoreManyMyFormsService,
  attachFormToEventsService,
  getFormBuilderStatsService,
  getFormsPresenceService,
  getFormsEditingNowService,
  getFormsOverviewService,
  getOrCreateViewLinkService,
  regenerateViewLinkService,
  revokeViewLinkService,
  getFormByViewTokenService,
};
