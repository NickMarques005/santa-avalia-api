import { Job } from 'bullmq';
import { verifyAccountMailService } from '@resources/mail';

/**
 * Função que será executada toda vez que um job for retirado da fila.
 * Recebe o job com os dados para enviar o e-mail.
 * Aqui é onde acontece a execução real da tarefa assincrona.
 * 
 * @param job - objeto que contém os dados enviados na fila (ex: nome, email, link)
 */
export const sendAccountVerificationEmailProcessor = async (job: Job) => {
    const { name, email, role, verifyLink } = job.data;

    // Executa o serviço de envio de e-mail
    await verifyAccountMailService({
        name,
        email,
        role,
        verifyLink
    });
};
