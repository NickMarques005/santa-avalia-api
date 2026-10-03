import { Types } from "mongoose";
import { BadRequestError, ConflictError } from "@utils/errors";
import { ProjectModel } from "@domains/projects/models/project.model";
import { UserModel } from "@domains/users/models/user.model";
import { findConflictedPairs, isEmailInGroup, normalizeEmail, type GroupMemberLike } from "../utils/evaluatorConflict.helper";

/**
 * Conflito de interesse (Fase 4a-5) — consultas ao Mongo em volta das funções puras de
 * `utils/evaluatorConflict.helper.ts`. O casamento é pelo e-mail: `groupMembers` não guarda `userId`.
 */

export const EVALUATOR_IS_PROJECT_MEMBER = "EVALUATOR_IS_PROJECT_MEMBER";

/** Ids únicos e válidos: um id malformado não pode casar com nada, mas faria o Mongoose lançar `CastError` na consulta toda. */
const unique = (ids: string[]) => Array.from(new Set(ids.filter((id) => id && Types.ObjectId.isValid(id))));

const loadEmailsByUserId = async (userIds: string[]): Promise<Map<string, string | null>> => {
    if (userIds.length === 0) return new Map();
    const users = await UserModel.find({ _id: { $in: userIds } })
        .select("email")
        .lean()
        .exec();
    return new Map(users.map((user) => [String(user._id), (user as { email?: string | null }).email ?? null]));
};

/**
 * Pares `projeto:avaliador` em conflito num lote de vínculos — 2 consultas (projetos e usuários), não 1 por
 * avaliador. Base da materialização (pula o conflitante) e da prontidão de publicação.
 */
export const loadConflictedPairs = async (
    assignments: { projectId: unknown; gradedEvaluators?: { userId: unknown }[] }[],
): Promise<Set<string>> => {
    const rows = assignments
        .map((assignment) => ({
            projectId: String(assignment.projectId),
            evaluatorIds: (assignment.gradedEvaluators ?? []).map((evaluator) => String(evaluator.userId)),
        }))
        .filter((row) => row.evaluatorIds.length > 0);
    const projectIds = unique(rows.map((row) => row.projectId));
    const userIds = unique(rows.flatMap((row) => row.evaluatorIds));
    // Sem nenhum id válido não há o que consultar (nem como haver conflito).
    if (projectIds.length === 0 || userIds.length === 0) return new Set();

    const [projects, emailByUserId] = await Promise.all([
        ProjectModel.find({ _id: { $in: projectIds } })
            .select("groupMembers.email")
            .lean()
            .exec(),
        loadEmailsByUserId(userIds),
    ]);
    const groupMembersByProject = new Map(
        projects.map((project) => [String(project._id), ((project as { groupMembers?: GroupMemberLike[] }).groupMembers ?? [])]),
    );
    return findConflictedPairs({ assignments: rows, groupMembersByProject, emailByUserId });
};

/**
 * Criar/editar um vínculo com avaliador que é integrante do grupo do projeto ⇒ 400 com o nome de quem conflita.
 * `project.groupMembers` já vem carregado pelo chamador (criação) — sem consulta extra de projeto.
 */
export const assertEvaluatorsNotInProjectGroup = async (
    project: { name?: string | null; groupMembers?: GroupMemberLike[] | null },
    evaluators: { userId: string; name: string }[],
): Promise<void> => {
    const groupMembers = project.groupMembers ?? [];
    if (evaluators.length === 0 || !groupMembers.some((member) => normalizeEmail(member.email))) return;

    const emailByUserId = await loadEmailsByUserId(unique(evaluators.map((evaluator) => evaluator.userId)));
    const conflicted = evaluators.filter((evaluator) => isEmailInGroup(emailByUserId.get(evaluator.userId), groupMembers));
    if (conflicted.length === 0) return;

    const names = conflicted.map((evaluator) => evaluator.name).join(", ");
    throw new BadRequestError(
        conflicted.length === 1
            ? `${names} é integrante do grupo do projeto${project.name ? ` "${project.name}"` : ""} e não pode avaliá-lo (conflito de interesse).`
            : `${names} são integrantes do grupo do projeto${project.name ? ` "${project.name}"` : ""} e não podem avaliá-lo (conflito de interesse).`,
        EVALUATOR_IS_PROJECT_MEMBER,
        { evaluators: conflicted.map((evaluator) => ({ id: evaluator.userId, name: evaluator.name })) },
    );
};

/**
 * Defesa no ENVIO: o grupo do projeto pode ter ganhado o avaliador depois de a avaliação existir (edição de projeto
 * com o vínculo já criado). Não roda no autosave (a cada ~1,5 s) — só quando o avaliador tenta enviar.
 */
export const assertEvaluatorNotInProjectGroup = async (projectId: string, evaluatorId: string): Promise<void> => {
    const [project, emailByUserId] = await Promise.all([
        ProjectModel.findById(projectId).select("name groupMembers.email").lean().exec(),
        loadEmailsByUserId([evaluatorId]),
    ]);
    const groupMembers = (project as { groupMembers?: GroupMemberLike[] } | null)?.groupMembers ?? [];
    if (isEmailInGroup(emailByUserId.get(evaluatorId), groupMembers)) {
        throw new ConflictError(
            "Você é integrante do grupo deste projeto e não pode enviar a avaliação dele (conflito de interesse).",
            EVALUATOR_IS_PROJECT_MEMBER,
        );
    }
};
