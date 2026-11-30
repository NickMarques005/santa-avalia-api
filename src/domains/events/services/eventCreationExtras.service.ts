import { Types } from "mongoose";
import * as eventMembersRepo from "../repositories/eventMembers.repository";
import * as userRepo from "../../users/repositories/user.repository";
import { AcademicEvent } from "@app-types/features/event/event.types";
import { userCanBeEventOrganizer } from "../helpers/userCanBeEventOrganizer.helper";
import { createProjectService } from "@domains/projects/services/project.service";
import {
  applyDisciplineTemplateService,
  createDisciplineService,
} from "@domains/disciplines/services/discipline.service";
import { notifyMembersAdded } from "./eventMembers.service";
import { CreateEventInput } from "../dtos/eventCore.dto";

// Project exige >= 1 integrante; projeto simples do painel de criação pode não
// ter líder informado — nasce com um provisório, editável depois.
const PROVISIONAL_LEADER_NAME = "Integrante provisório";

type Creator = { _id: unknown; role?: string | null };

/**
 * Persiste o que o painel de criação envia além do evento em si: membros,
 * disciplinas e projetos. O evento já existe quando isto roda — falha em um
 * item nunca desfaz a criação; vira aviso na resposta e os demais seguem.
 */
export const seedEventCreationExtras = async (
  event: AcademicEvent,
  creator: Creator,
  creatorUid: string,
  dto: CreateEventInput,
): Promise<string[]> => {
  const warnings: string[] = [];
  warnings.push(...(await seedMembers(event, creator, creatorUid, dto)));
  warnings.push(...(await seedDisciplines(event, creator, creatorUid, dto)));
  warnings.push(...(await seedProjects(event, creatorUid, dto)));
  return warnings;
};

const seedMembers = async (
  event: AcademicEvent,
  creator: Creator,
  creatorUid: string,
  dto: CreateEventInput,
): Promise<string[]> => {
  const creatorId = String(creator._id);
  const organizerSet = new Set(dto.organizerIds);
  const ids = [...new Set([...dto.memberIds, ...dto.organizerIds])].filter(
    (id) => id !== creatorId,
  );

  const warnings: string[] = [];
  const added: string[] = [];

  for (const id of ids) {
    if (!Types.ObjectId.isValid(id)) {
      warnings.push("Um membro informado é inválido e não foi adicionado.");
      continue;
    }
    const target = await userRepo.findUserById(id);
    if (!target || target.status !== "active") {
      warnings.push("Um membro informado não foi encontrado ou está inativo.");
      continue;
    }

    const targetOid = target._id as Types.ObjectId;
    await eventMembersRepo.addMembersToEvent(event.id, [targetOid]);
    await eventMembersRepo.createEventMembership(event.id, targetOid, "direct_add");

    if (organizerSet.has(id)) {
      if (userCanBeEventOrganizer(target.role as any)) {
        await eventMembersRepo.addOrganizerToEvent(event.id, targetOid);
      } else {
        warnings.push(
          `${target.name} foi adicionado como membro comum — só gerente/administrador pode ser organizador.`,
        );
      }
    }
    added.push(id);
  }

  if (added.length > 0) {
    notifyMembersAdded(event, creatorUid, added).catch((err) =>
      console.error("(createEvent) Falha ao notificar membros adicionados:", err),
    );
  }
  return warnings;
};

const seedDisciplines = async (
  event: AcademicEvent,
  creator: Creator,
  creatorUid: string,
  dto: CreateEventInput,
): Promise<string[]> => {
  const warnings: string[] = [];
  const isAdmin = creator.role === "administrador";

  // sequencial: o dedupe por nome precisa enxergar as disciplinas já criadas no lote
  for (const item of dto.disciplines ?? []) {
    try {
      if (item.templateId && Types.ObjectId.isValid(item.templateId)) {
        await applyDisciplineTemplateService(event.id, item.templateId, creatorUid, isAdmin);
      } else {
        await createDisciplineService({
          name: item.name,
          description: item.description ?? "",
          eventId: event.id,
          createdBy: creatorUid,
        });
      }
    } catch (err: any) {
      warnings.push(`Disciplina "${item.name}" não foi criada: ${err?.message ?? "erro desconhecido"}`);
    }
  }
  return warnings;
};

const seedProjects = async (
  event: AcademicEvent,
  creatorUid: string,
  dto: CreateEventInput,
): Promise<string[]> => {
  const warnings: string[] = [];

  for (const item of dto.projects ?? []) {
    const leader = item.leaderName?.trim();
    try {
      await createProjectService({
        name: item.name.trim(),
        eventId: event.id,
        createdBy: creatorUid,
        groupMembers: [{ name: leader || PROVISIONAL_LEADER_NAME, isLeader: true }],
      } as Parameters<typeof createProjectService>[0]);
    } catch (err: any) {
      warnings.push(`Projeto "${item.name}" não foi criado: ${err?.message ?? "erro desconhecido"}`);
    }
  }
  return warnings;
};
