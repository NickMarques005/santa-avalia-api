import { IDiscipline } from "@domains/disciplines/models/discipline.model.types";
import { Discipline } from "@app-types/features/discipline/discipline.types";
import { AcademicResponsible } from "@app-types/shared/academicResponsible.types";
import { DisciplineRepository } from "../repositories/discipline.repository";
import { ConflictError, userSafeMessage } from "@utils/errors";
import { TemplateDisciplineRepository } from "@domains/templates/discipline/repositories/templateDiscipline.repository";
import { nameKey } from "@utils/helpers/search/accentInsensitiveRegex.helper";
import { objectStorageService } from "@resources/storage/services/objectStorage.service";
import { TEMP_FOLDER } from "@app-types/storage/storagePaths.types";
import { Types } from "mongoose";
import { recordBulkActivity } from "@domains/activities/helpers/recordBulkActivity.helper";
import { buildBulkActivityMessage } from "@domains/activities/helpers/bulkActivityMessage.helper";
import { resolveUserObjectId } from "@utils/helpers/user/resolveUserObjectId.helper";
import { processAcademicResponsiblesForCreate } from "@utils/helpers/academicResponsible/academicResponsibleImage.helper";
import { bold } from "@utils/helpers/format/inlineMarkup.helper";
import { assertCanViewTemplate, matchesTemplatePayload } from "./disciplineTemplates.service";
import { fmt, notifyDisciplineChange } from "./discipline.shared";

type CreateOpts = {
  name: string;
  description?: string;
  eventId?: string | null;
  presentationId?: string | null;
  createdBy?: string | null;
  image?: { url: string; imageId: string | null } | null;
  academicResponsibles?: AcademicResponsible[] | null;
  // se vier, a disciplina registra a linhagem do template (usageCount/snapshot) —
  // mesmo padrão de applyDisciplineTemplateService, mas sem exigir um endpoint
  // separado já que aqui o usuário pode ter editado nome/descrição/imagem por
  // cima do template.
  templateId?: string | null;
  isAdmin?: boolean;
  // lote: o chamador grava 1 EventActivity resumindo tudo
  skipActivity?: boolean;
};

export type CreateManyDisciplinesResult = {
  created: Discipline[];
  failed: { name: string; reason: string }[];
};

/**
 * Cria disciplina "do zero" (sem template). Para criar a partir de um
 * template, usar `applyDisciplineTemplateService`.
 * Evita duplicidade por (eventId + name).
 */
export const createDisciplineService = async (opts: CreateOpts): Promise<Discipline> => {
  const { name, eventId = null, presentationId = null, createdBy = null, description = "" } = opts;

  const existing = await DisciplineRepository.findByNameAndEvent(name, eventId, presentationId);
  if (existing) {
    throw new ConflictError(`Disciplina com esse nome já existe ${presentationId ? "nesta apresentação" : "neste evento"}.`);
  }

  let disciplineImage = opts.image ?? null;
  if (disciplineImage?.imageId?.startsWith(`${TEMP_FOLDER}/`)) {
    const moved = await objectStorageService.moveImageFromTemp(disciplineImage.imageId, "discipline");
    disciplineImage = { url: moved.newUrl, imageId: moved.newPublicId };
  }

  const academicResponsibles = await processAcademicResponsiblesForCreate(opts.academicResponsibles);

  // createdBy chega como Firebase UID (req.user.uid) — o schema espera o
  // ObjectId do documento User, nunca o UID cru.
  const createdByOid = await resolveUserObjectId(createdBy);

  // templateId opcional (criação livre com base num template, mas com campos já
  // possivelmente editados pelo usuário) — só registra a linhagem, não copia
  // valores do template por cima do que o usuário mandou.
  let templateLineage: {
    templateId?: string;
    templateSnapshot?: IDiscipline["templateSnapshot"];
  } = {};
  // true só quando o que foi submetido é idêntico ao template escolhido —
  // se o usuário editou qualquer campo (no configurar-disciplina) antes de
  // enviar, já nasce como personalizada.
  let isTemplate = false;
  if (opts.templateId) {
    const tpl = await TemplateDisciplineRepository.findTemplateByIdAnyStateLean(opts.templateId);
    if (tpl) {
      await assertCanViewTemplate(tpl, createdBy, opts.isAdmin ?? false);
      templateLineage = {
        templateId: opts.templateId,
        templateSnapshot: {
          id: tpl._id?.toString?.(),
          name: tpl.name,
          description: tpl.description ?? "",
          avatarUrl: tpl.avatarUrl ?? null,
          academicResponsibles: tpl.academicResponsibles ?? [],
        },
      };
      isTemplate = matchesTemplatePayload(
        { name, description, avatarUrl: disciplineImage?.url ?? null, academicResponsibles },
        {
          name: tpl.name,
          description: tpl.description ?? "",
          avatarUrl: tpl.avatarUrl ?? null,
          academicResponsibles: tpl.academicResponsibles ?? [],
        },
      );
    }
  }

  const payload: Partial<IDiscipline> & { createdBy?: Types.ObjectId | null } = {
    name,
    description,
    eventId: eventId || null,
    presentationId: presentationId || null,
    image: disciplineImage,
    academicResponsibles,
    createdBy: createdByOid,
    isTemplate,
    ...templateLineage,
  };

  const created = await DisciplineRepository.create(payload);

  if (opts.templateId) {
    await TemplateDisciplineRepository.incrementUsage(opts.templateId).catch(() => null);
  }

  const disciplineOut = fmt<Discipline>(created);
  notifyDisciplineChange(
    disciplineOut,
    createdBy,
    "discipline_created",
    "discipline-created",
    `Disciplina ${bold(disciplineOut.name)} foi criada.`,
    { skipActivity: opts.skipActivity },
  );
  return disciplineOut;
};

type DisciplineOwner = { eventId?: string | null; presentationId?: string | null };

/** nameKey → id das disciplinas vivas do dono; o índice único só barra nome idêntico, isto barra "Matematica" × "Matemática". */
const loadDisciplineKeys = async ({ eventId = null, presentationId = null }: DisciplineOwner) => {
  const docs = await DisciplineRepository.findKeysByOwner(eventId, presentationId);
  return new Map(docs.map((d) => [nameKey(d.name), String(d._id)]));
};

const recordDisciplinesCreatedActivity = async (eventId: string | null | undefined, actor: string | null | undefined, count: number) => {
  if (!eventId || count === 0) return;
  await recordBulkActivity(
    eventId,
    actor,
    "discipline-created",
    "discipline",
    buildBulkActivityMessage(count, "disciplina", "disciplinas", "criada", "criadas"),
  );
};

/**
 * Cria várias disciplinas do mesmo dono numa só chamada (painel em lote e
 * importação CSV). Loop sequencial; item com erro ou nome já existente
 * (ignorando acento/caixa) vai para `failed` sem abortar o lote. 1 única
 * EventActivity resume o lote; cada item ainda emite seu socket.
 */
export const createManyDisciplinesService = async (
  items: CreateOpts[],
): Promise<CreateManyDisciplinesResult> => {
  const created: Discipline[] = [];
  const failed: { name: string; reason: string }[] = [];
  if (items.length === 0) return { created, failed };

  const owner = { eventId: items[0].eventId, presentationId: items[0].presentationId };
  const taken = await loadDisciplineKeys(owner);

  for (const item of items) {
    const key = nameKey(item.name);
    if (taken.has(key)) {
      failed.push({ name: item.name, reason: "Já existe uma disciplina com esse nome." });
      continue;
    }
    try {
      const discipline = await createDisciplineService({ ...item, ...owner, skipActivity: true });
      created.push(discipline);
      taken.set(key, discipline.id);
    } catch (err: any) {
      failed.push({ name: item.name, reason: userSafeMessage(err, "Erro ao criar disciplina") });
    }
  }

  await recordDisciplinesCreatedActivity(owner.eventId, items[0].createdBy, created.length);
  return { created, failed };
};

export type ResolveDisciplinesByNameResult = {
  /** nameKey → id (existentes + criadas agora) */
  ids: Map<string, string>;
  created: string[];
  /** nameKey → motivo, para as que não existiam e não puderam ser criadas */
  failed: Map<string, string>;
};

/** Importação de projetos: disciplinas citadas por nome; as que faltam nascem agora. */
export const resolveDisciplinesByNameService = async (
  owner: DisciplineOwner,
  names: string[],
  createdBy?: string | null,
): Promise<ResolveDisciplinesByNameResult> => {
  const ids = await loadDisciplineKeys(owner);
  const created: string[] = [];
  const failed = new Map<string, string>();

  const missing = new Map<string, string>();
  for (const raw of names) {
    const name = raw.trim().replace(/\s+/g, " ");
    const key = nameKey(name);
    if (key && !ids.has(key) && !missing.has(key)) missing.set(key, name);
  }

  for (const [key, name] of missing) {
    try {
      const discipline = await createDisciplineService({ name, ...owner, createdBy, skipActivity: true });
      ids.set(key, discipline.id);
      created.push(discipline.name);
    } catch (err: any) {
      failed.set(key, userSafeMessage(err, "Erro ao criar disciplina"));
    }
  }

  await recordDisciplinesCreatedActivity(owner.eventId, createdBy, created.length);
  return { ids, created, failed };
};
