import { Job } from 'bullmq';
import { verifyAccountMailService, welcomeUserMailService } from '@resources/mail';

/**
 * Função que será executada toda vez que um job for retirado da fila.
 * Recebe o job com os dados para enviar o e-mail.
 * Aqui é onde acontece a execução real da tarefa assincrona.
 * 
 * @param job - objeto que contém os dados enviados na fila (ex: nome, email)
 */
export const sendWelcomeUserEmailProcessor = async (job: Job) => {
    const { name, email } = job.data;

    // Executa o serviço de envio de e-mail
    await welcomeUserMailService({
        name,
        email
    });
};
