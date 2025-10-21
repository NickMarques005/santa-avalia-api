import { MailQueueType } from '@app-types/queue/queue.types';
import { getBullMQRedisConnection } from '@resources/database/redis/redis.connection';
import { Queue } from 'bullmq';

/**
 * Lista de filas BullMQ a serem limpas.
 */
const QUEUE_NAMES: MailQueueType[] = [
    'send-account-verification-email',
    'send-reset-password-email'
];

const CLEANUP_CONFIG = {
    completed: {
        msAgo: 60 * 1000, // 1 minuto
        limit: 1000,
    },
    failed: {
        msAgo: 5 * 60 * 1000, // 5 minutos
        limit: 1000,
    },
};

export const cleanAllQueues = async () => {
    const connection = getBullMQRedisConnection();

    for (const name of QUEUE_NAMES) {
        const queue = new Queue(name, { connection });

        console.log(`🧹 Limpando fila: ${name}`);

        await queue.clean(
            CLEANUP_CONFIG.completed.msAgo,
            CLEANUP_CONFIG.completed.limit,
            'completed'
        );

        await queue.clean(
            CLEANUP_CONFIG.failed.msAgo,
            CLEANUP_CONFIG.failed.limit,
            'failed'
        );

        await queue.close();
    }

    console.log('✅ Todas as filas foram limpas com sucesso.');
};

// Executa diretamente se chamado por CLI
if (require.main === module) {
    cleanAllQueues().catch((err) => {
        console.error('❌ Erro ao limpar filas:', err);
        process.exit(1);
    });
}