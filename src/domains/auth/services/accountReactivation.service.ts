import {
    createAccountAccessToken,
    findAccountAccessToken,
    findActiveTokenByUserId,
    markTokenAsUsed,
} from "../repositories/accountAccessToken.repository";
import {
    findUserByEmail,
    findUserByUsername,
    findUserById,
} from "@domains/users/repositories/user.repository";
import {
    createRequest,
    findPendingRequestByRequesterAndType,
} from "@domains/requests/repositories/request.repository";
import { addAccountReactivationLinkEmailJob } from "@resources/queues/workers/mail/accountReactivationLink/accountReactivationLink.mail.job";
import { addAccountReactivationRequestEmailJob } from "@resources/queues/workers/mail/accountReactivationRequest/accountReactivationRequest.mail.job";
import { BadRequestError, ConflictError, NotFoundError } from "@utils/errors";
import { Types } from "mongoose";

export const accountReactivationService = {
    /**
     * Recebe email ou username, busca usuário inactive e envia link de reativação.
     * Sempre retorna sem revelar se o usuário existe ou qual o status da conta.
     */
    async requestReactivationToken(identifier: string): Promise<void> {
        let user = await findUserByEmail(identifier);
        if (!user) {
            user = await findUserByUsername(identifier);
        }

        // Resposta unificada: não revelar existência ou status da conta
        if (!user || user.status !== "inactive") return;

        const existingToken = await findActiveTokenByUserId(user._id.toString());
        if (existingToken) return; // ainda no cooldown de 1 hora

        const token = await createAccountAccessToken(user._id.toString());

        const reactivationLink = `${process.env.FRONTEND_BASE_URL}/reativar-conta/confirmar?token=${token}`;

        addAccountReactivationLinkEmailJob({
            name: user.name,
            email: user.email,
            reactivationLink,
        }).catch((err) => console.error("Erro ao enfileirar email de link de reativação:", err));
    },

    /**
     * Valida o token de reativação, cria a request de account_reactivation
     * e envia confirmação ao usuário.
     */
    async confirmReactivationToken(token: string, message?: string): Promise<void> {
        const tokenRecord = await findAccountAccessToken(token);
        if (!tokenRecord) throw new BadRequestError("Token inválido ou expirado.");
        if (tokenRecord.usedAt) throw new BadRequestError("Este link já foi utilizado.");
        if (tokenRecord.expiresAt < new Date()) throw new BadRequestError("Link expirado. Solicite um novo.");

        const user = await findUserById(tokenRecord.userId.toString());
        if (!user) throw new NotFoundError("Usuário não encontrado.");
        if (user.status !== "inactive") {
            throw new BadRequestError("Esta conta não está inativa e não pode ser reativada por este fluxo.");
        }

        const existing = await findPendingRequestByRequesterAndType(
            user._id.toString(),
            "account_reactivation",
        );
        if (existing) {
            throw new ConflictError(
                "Já existe uma solicitação de reativação pendente para esta conta. Aguarde a análise do administrador.",
            );
        }

        await markTokenAsUsed(token);

        const defaultMessage = `${user.name} (${user.email}) confirmou a solicitação de reativação via link enviado por e-mail.`;

        await createRequest({
            type: "account_reactivation",
            priority: "high",
            requesterId: new Types.ObjectId(user._id.toString()),
            requesterName: user.name,
            title: `Reativação de conta — ${user.name}`,
            message: message || defaultMessage,
            expiresAt: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000),
        });

        addAccountReactivationRequestEmailJob({
            name: user.name,
            email: user.email,
        }).catch((err) => console.error("Erro ao enfileirar email de confirmação de reativação:", err));
    },
};
