import { collectGroupEmails, normalizeEmail, type GroupMemberLike } from "@domains/evaluations/utils/evaluatorConflict.helper";

/**
 * "Autores" de um projeto com conta no app (Fase 6). `groupMembers` guarda nome/e-mail/RA e NÃO `userId`, então o
 * vínculo é pelo e-mail: a conta de mesmo e-mail (sem distinção de caixa) é a autora. Funções PURAS; as consultas
 * ao Mongo ficam em `services/projectAuthors.service.ts`.
 */

export interface AuthorProjectRow {
  projectId: string;
  name: string;
  slug: string | null;
  groupMembers: GroupMemberLike[];
}

export interface ProjectAuthors {
  projectId: string;
  name: string;
  slug: string | null;
  /** Contas (ObjectId em string) casadas por e-mail; vazio = ninguém do grupo tem conta. */
  userIds: string[];
}

/** E-mails (normalizados, únicos) de todos os integrantes de todos os projetos — a lista que vai à consulta de usuários. */
export const collectProjectEmails = (projects: AuthorProjectRow[]): string[] => {
  const emails = new Set<string>();
  for (const project of projects) for (const email of collectGroupEmails(project.groupMembers)) emails.add(email);
  return Array.from(emails);
};

/** `userIdByEmail` tem as chaves JÁ normalizadas (minúsculas). */
export const matchProjectAuthors = (projects: AuthorProjectRow[], userIdByEmail: Map<string, string>): ProjectAuthors[] =>
  projects.map((project) => {
    const userIds = new Set<string>();
    for (const email of collectGroupEmails(project.groupMembers)) {
      const userId = userIdByEmail.get(email);
      if (userId) userIds.add(userId);
    }
    return { projectId: project.projectId, name: project.name, slug: project.slug, userIds: Array.from(userIds) };
  });

/** O e-mail do visitante logado pertence a um integrante do grupo? (e-mail ausente nunca casa) */
export const isProjectAuthorEmail = (email: string | null | undefined, groupMembers: GroupMemberLike[] | null | undefined): boolean => {
  const normalized = normalizeEmail(email);
  return normalized !== "" && collectGroupEmails(groupMembers).has(normalized);
};
