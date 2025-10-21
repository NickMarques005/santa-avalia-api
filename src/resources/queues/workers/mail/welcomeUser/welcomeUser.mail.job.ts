import { getBullMQRedisConnection } from '@resources/database/redis/redis.connection';
import { Queue } from 'bullmq';

/**
 * Cria uma fila chamada 'send-welcome-user-email'.
 * Essa fila será usada para enfileirar jobs de envio de e-mail de boas-vindas ao app.
 */


let queue: Queue | null = null;

export const getSendWelcomeUserEmailQueue = async () => {
    if (!queue) {
        const connection = await getBullMQRedisConnection();
        queue = new Queue('send-welcome-user-email', { connection });
    }
    return queue;
};

export const addWelcomeUserEmailJob = async (data: {
    name: string;
    email: string;
}) => {
    const queue = await getSendWelcomeUserEmailQueue();

    await queue.add('send-welcome-user-email', data, {
        attempts: 3,
        backoff: { type: 'exponential', delay: 5000 },
        removeOnComplete: true,
        removeOnFail: true,
    });
};