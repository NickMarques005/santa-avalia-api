import { Worker } from 'bullmq';
import { getBullMQRedisConnection } from '@resources/database/redis/redis.connection';
import { sendWelcomeUserEmailProcessor } from './welcomeUser.mail.processor';

/**
 * Função que inicializa um worker que "escuta" a fila 'send-welcome-user-email'.
 * Sempre que um job for adicionado, esse worker irá processá-lo usando a função sendWelcomeUserEmailProcessor.
 * 
 * O worker roda continuamente e pode processar múltiplos jobs em paralelo (concurrency).
 */
export const sendWelcomeUserEmailWorker = async () => {
    const connection = await getBullMQRedisConnection();

    const worker = new Worker(
        'send-welcome-user-email',
        sendWelcomeUserEmailProcessor,
        {
            connection,
            concurrency: 5,
        }
    );

    worker.on('completed', job => {
        console.log(`✅ Job de envio de email concluído (ID: ${job.id})`);
    });

    worker.on('failed', (job, err) => {
        console.error(`❌ Job falhou (ID: ${job?.id}):`, err);
    });
};
