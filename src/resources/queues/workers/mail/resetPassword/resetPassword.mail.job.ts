import { getBullMQRedisConnection } from '@resources/database/redis/redis.connection';
import { Queue } from 'bullmq';

/**
 * Cria uma fila chamada 'send-reset-password-email'.
 * Essa fila será usada para enfileirar jobs de envio de e-mail de redefinição de senha.
 */

let queue: Queue | null = null;

export const getSendResetPasswordEmailQueue = async () => {
    if (!queue) {
        const connection = await getBullMQRedisConnection();
        queue = new Queue('send-reset-password-email', { connection });
    }
    return queue;
};

export const addResetPasswordEmailJob = async (data: {
    name: string;
    email: string;
    resetLink: string;
}) => {
    const queue = await getSendResetPasswordEmailQueue();

    await queue.add('send-reset-password-email', data, {
        attempts: 3,
        backoff: { type: 'exponential', delay: 5000 },
        removeOnComplete: true,
        removeOnFail: true,
    });
};
