import { getBullMQRedisConnection } from '@resources/database/redis/redis.connection';
import { Queue } from 'bullmq';

/**
 * Cria uma fila chamada 'send-account-verification-email'.
 * Essa fila será usada para enfileirar jobs de envio de e-mail de verificação da conta.
 */


let queue: Queue | null = null;

export const getSendAccountVerificationEmailQueue = async () => {
    if (!queue) {
        const connection = await getBullMQRedisConnection();
        queue = new Queue('send-account-verification-email', { connection });
    }
    return queue;
};

export const addAccountVerificationEmailJob = async (data: {
    name: string;
    email: string;
    role: string;
    verifyLink: string;
}) => {
    const queue = await getSendAccountVerificationEmailQueue();

    await queue.add('send-account-verification-email', data, {
        attempts: 3,
        backoff: { type: 'exponential', delay: 5000 },
        removeOnComplete: true,
        removeOnFail: true,
    });
};