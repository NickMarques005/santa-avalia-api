import { Discipline } from "@app-types/features/discipline/discipline.types";
import { AcademicResponsible } from "@app-types/shared/academicResponsible.types";
import { TemplateDiscipline } from "@app-types/features/template/template.types";
import { DisciplineRepository } from "../repositories/discipline.repository";
import { ConflictError, NotFoundError } from "@utils/errors";
import { TemplateDisciplineRepository } from "@domains/templates/discipline/repositories/templateDiscipline.repository";
import { Types } from "mongoose";
import { resolveUserObjectId } from "@utils/helpers/user/resolveUserObjectId.helper";
import { assertTemplatePermission } from "@domains/templates/shared/templatePermission.helper";
import formatEntityId from "@utils/helpers/format/formatEntityId.helper";
import { bold } from "@utils/helpers/format/inlineMarkup.helper";
import { fmt, notifyDisciplineChange } from "./discipline.shared";

/**
 * Aplicar/usar um template segue a mesma regra de "Ver/aplicar" da tabela de
 * permissões dos templates — `personal` de outro usuário não pode ser
 * usado só por saber o id.
 */
export const assertCanViewTemplate = async (
  tpl: { ownerId?: Types.ObjectId | null; visibility: string; isEditableByOthers?: boolean },
  actorUid: string | null | undefined,
  isAdmin: boolean,
) => {
  const actorOid = await resolveUserObjectId(actorUid);
  assertTemplatePermission(
    {
      ownerId: tpl.ownerId ? String(tpl.ownerId) : null,
      visibility: tpl.visibility as "personal" | "shared" | "global",
      isEditableByOthers: tpl.isEditableByOthers,
    },
    actorOid ? String(actorOid) : null,
    isAdmin,
    "view",
  );
};

/** Payload de template de disciplina — snapshot independente aplicado por cópia. */
type DisciplineTemplatePayload = {
  name: string;
  description?: string;
  avatarUrl?: string | null;
  academicResponsibles?: AcademicResponsible[];
};

/**
 * true quando os campos submetidos são idênticos aos valores "canônicos" do
 * template selecionado — ou seja, a disciplina nasce sem nenhuma edição em
 * cima do template.
 */
export const matchesTemplatePayload = (
  submitted: {
    name: string;
    description?: string;
    avatarUrl?: string | null;
    academicResponsibles?: AcademicResponsible[];
  },
  tpl: DisciplineTemplatePayload,
): boolean => {
  return (
    submitted.name === tpl.name &&
    (submitted.description ?? "") === (tpl.description ?? "") &&
    (submitted.avatarUrl ?? null) === (tpl.avatarUrl ?? null) &&
    JSON.stringify(submitted.academicResponsibles ?? []) === JSON.stringify(tpl.academicResponsibles ?? [])
  );
};

/**
 * Aplica um template da biblioteca (`TemplateDisciplineModel`) criando uma
 * disciplina nova e independente no evento — snapshot de
 * name/description/avatarUrl/academicResponsibles, nunca vínculo vivo.
 * Editar o template depois não afeta disciplinas já criadas a partir dele.
 */
export const applyDisciplineTemplateService = async (
  eventId: string,
  templateId: string,
  createdBy?: string | null,
  isAdmin = false,
): Promise<Discipline> => {
  const tpl = await TemplateDisciplineRepository.findTemplateByIdAnyStateLean(templateId);
  if (!tpl) throw new NotFoundError("Template não encontrado.");
  await assertCanViewTemplate(tpl, createdBy, isAdmin);

  const name = tpl.name;

  const existing = await DisciplineRepository.findByNameAndEvent(name, eventId);
  if (existing) throw new ConflictError("Disciplina com esse nome já existe para este evento.");

  const createdByOid = await resolveUserObjectId(createdBy);

  const created = await DisciplineRepository.create({
    name,
    description: tpl.description ?? "",
    eventId,
    // TemplateDiscipline só tem avatarUrl (sem conceito de image/imageId) —
    // vira o `image` da disciplina, que passa a ser a única fonte de
    // avatarUrl computado (ver withAvatarUrl).
    image: tpl.avatarUrl ? { url: tpl.avatarUrl, imageId: null } : null,
    academicResponsibles: tpl.academicResponsibles ?? [],
    createdBy: createdByOid,
    // esse fluxo copia os campos do template verbatim, sem passo de edição
    // do usuário no meio — por construção sempre nasce "ainda é o template".
    isTemplate: true,
    templateId,
    templateSnapshot: {
      id: tpl._id?.toString?.(),
      name: tpl.name,
      description: tpl.description ?? "",
      avatarUrl: tpl.avatarUrl ?? null,
      academicResponsibles: tpl.academicResponsibles ?? [],
    },
  });

  await TemplateDisciplineRepository.incrementUsage(templateId).catch(() => null);

  const disciplineOut = fmt<Discipline>(created);
  notifyDisciplineChange(
    disciplineOut,
    createdBy,
    "discipline_created",
    "discipline-template-applied",
    `Disciplina ${bold(disciplineOut.name)} foi criada a partir de um template.`,
  );
  return disciplineOut;
};

/**
 * Promove uma disciplina existente a template da biblioteca — snapshot
 * independente em `TemplateDisciplineModel`. A disciplina de origem não é
 * alterada nem passa a referenciar o template criado. Sempre nasce
 * `personal` — promover a `shared`/`global` é uma ação separada
 * (ver template-discipline.service.ts).
 *
 * Devolve o TEMPLATE recém-criado (não a disciplina de origem) — espelha
 * promoteFormToTemplateService (form-template.service.ts). O frontend
 * (useCreateDisciplineTemplateBehavior) precisa do id do template pra
 * aplicar os metadados escolhidos (nome/descrição/tags) e a visibilidade
 * logo em seguida.
 */
export const saveDisciplineAsTemplateService = async (
  disciplineId: string,
  createdBy?: string | null,
): Promise<TemplateDiscipline> => {
  const discipline = await DisciplineRepository.findByIdLean(disciplineId);
  if (!discipline) throw new NotFoundError("Disciplina não encontrada.");

  const createdByOid = await resolveUserObjectId(createdBy);

  const created = await TemplateDisciplineRepository.createTemplate({
    name: discipline.name,
    description: discipline.description ?? "",
    templateType: "discipline",
    avatarUrl: discipline.image?.url ?? null,
    academicResponsibles: discipline.academicResponsibles ?? [],
    ownerId: createdByOid,
    visibility: "personal",
    usageCount: 0,
    createdBy: createdByOid,
  });

  return formatEntityId(created, { removeV: true, dateToIso: true, deep: false }) as TemplateDiscipline;
};
