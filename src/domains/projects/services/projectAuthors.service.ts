import { Types } from "mongoose";
import { normalizeEmail } from "@domains/evaluations/utils/evaluatorConflict.helper";
import {
  collectProjectEmails,
  matchProjectAuthors,
  type AuthorProjectRow,
  type ProjectAuthors,
} from "../helpers/projectAuthors.helper";
import { findProjectsForFindProjectAuthorsByEvent, findUsersForFindProjectAuthorsByEvent } from "../repositories/projectAuthors.repository";

/**
 * Contas autoras dos projetos PUBLICADOS de um evento — base dos avisos #19/#21. Casa o e-mail dos
 * integrantes com a conta de mesmo e-mail; quem não tem conta simplesmente não aparece em `userIds`.
 * 2 consultas (projetos e usuários) para o evento inteiro, nunca 1 por projeto.
 */
export const findProjectAuthorsByEvent = async (eventId: string): Promise<ProjectAuthors[]> => {
  if (!Types.ObjectId.isValid(eventId)) return [];

  const rows = await findProjectsForFindProjectAuthorsByEvent(eventId);
  const projects: AuthorProjectRow[] = rows.map((row) => ({
    projectId: String(row._id),
    name: row.name,
    slug: (row as { slug?: string | null }).slug ?? null,
    groupMembers: (row as { groupMembers?: { email?: string | null }[] }).groupMembers ?? [],
  }));

  const emails = collectProjectEmails(projects);
  if (emails.length === 0) return matchProjectAuthors(projects, new Map());

  // Collation nível 2 = comparação sem distinção de caixa: o e-mail do usuário não é normalizado no cadastro.
  const users = await findUsersForFindProjectAuthorsByEvent(emails);
  const userIdByEmail = new Map<string, string>();
  for (const user of users) {
    const email = normalizeEmail((user as { email?: string | null }).email);
    if (email) userIdByEmail.set(email, String(user._id));
  }
  return matchProjectAuthors(projects, userIdByEmail);
};
