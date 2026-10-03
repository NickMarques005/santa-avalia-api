/**
 * Conflito de interesse (Fase 4a-5): o avaliador é integrante do grupo do projeto que avaliaria. `groupMembers`
 * guarda e-mail/RA, não `userId` — o casamento é pelo e-mail (sem distinção de caixa nem de espaços nas pontas).
 * Funções PURAS; as consultas ao Mongo ficam em `services/evaluatorConflict.service.ts`.
 */
export interface GroupMemberLike {
    email?: string | null;
}

export const normalizeEmail = (value: string | null | undefined): string => (value ?? "").trim().toLowerCase();

/** E-mails dos integrantes do grupo, normalizados; integrante sem e-mail não casa com ninguém. */
export const collectGroupEmails = (groupMembers: GroupMemberLike[] | null | undefined): Set<string> => {
    const emails = new Set<string>();
    for (const member of groupMembers ?? []) {
        const email = normalizeEmail(member.email);
        if (email) emails.add(email);
    }
    return emails;
};

/** `collectGroupEmails` nunca guarda e-mail vazio, então e-mail vazio/nulo nunca casa — nem com integrante sem e-mail. */
export const isEmailInGroup = (email: string | null | undefined, groupMembers: GroupMemberLike[] | null | undefined): boolean =>
    collectGroupEmails(groupMembers).has(normalizeEmail(email));

export const conflictKey = (projectId: string, userId: string) => `${projectId}:${userId}`;

/**
 * Pares `projeto:avaliador` em conflito, em lote. `assignments` são os vínculos com seus avaliadores;
 * `groupMembersByProject` e `emailByUserId` vêm de 2 consultas em lote (não 1 por avaliação).
 */
export const findConflictedPairs = (opts: {
    assignments: { projectId: string; evaluatorIds: string[] }[];
    groupMembersByProject: Map<string, GroupMemberLike[]>;
    emailByUserId: Map<string, string | null | undefined>;
}): Set<string> => {
    const conflicts = new Set<string>();
    for (const assignment of opts.assignments) {
        const groupEmails = collectGroupEmails(opts.groupMembersByProject.get(assignment.projectId));
        if (groupEmails.size === 0) continue;
        for (const evaluatorId of assignment.evaluatorIds) {
            const email = normalizeEmail(opts.emailByUserId.get(evaluatorId));
            if (email && groupEmails.has(email)) conflicts.add(conflictKey(assignment.projectId, evaluatorId));
        }
    }
    return conflicts;
};
