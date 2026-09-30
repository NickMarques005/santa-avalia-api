import type { Queue } from 'bullmq';
import { getBullMQRedisConnection } from '@resources/database/redis/redis.connection';
import { createQueue, getRegisteredQueues } from '@resources/queues/queueFactory';

/**
 * Limpeza de jobs concluídos/falhos de TODAS as filas BullMQ — inclusive as que este processo ainda não usou e as
 * legadas (descobertas no próprio Redis). Complementa a retenção da `queueFactory`: drena o que já tinha se
 * acumulado antes dela existir e serve de rede de segurança para qualquer job criado com opções próprias.
 *
 * Concluídos: 24 h de folga (cobre o dedupe por `jobId` das notificações, que dura 24 h). Falhos: 7 dias.
 */
const COMPLETED_GRACE_MS = 24 * 60 * 60 * 1000;
const FAILED_GRACE_MS = 7 * 24 * 60 * 60 * 1000;
const BATCH = 500;

/** Nomes das filas que têm a chave `bull:<nome>:meta` no Redis (SCAN, só leitura). Nome de fila BullMQ não tem ':'. */
export const discoverQueueNames = async (): Promise<string[]> => {
    const client = getBullMQRedisConnection();
    const names = new Set<string>();
    let cursor = '0';
    do {
        const [next, keys] = await client.scan(cursor, 'MATCH', 'bull:*:meta', 'COUNT', 500);
        cursor = next;
        for (const key of keys) {
            const name = key.split(':')[1];
            if (name) names.add(name);
        }
    } while (cursor !== '0');
    return Array.from(names);
};

const cleanInBatches = async (queue: Queue, graceMs: number, type: 'completed' | 'failed'): Promise<number> => {
    let total = 0;
    for (;;) {
        const removed = await queue.clean(graceMs, BATCH, type);
        total += removed.length;
        if (removed.length < BATCH) return total;
    }
};

export interface QueueCleanReport {
    queue: string;
    completed: number;
    failed: number;
}

export const cleanAllQueues = async (): Promise<QueueCleanReport[]> => {
    (await discoverQueueNames()).forEach((name) => createQueue(name));

    const reports: QueueCleanReport[] = [];
    for (const queue of getRegisteredQueues()) {
        const completed = await cleanInBatches(queue, COMPLETED_GRACE_MS, 'completed');
        const failed = await cleanInBatches(queue, FAILED_GRACE_MS, 'failed');
        reports.push({ queue: queue.name, completed, failed });
        if (completed + failed > 0) {
            console.log(`🧹 (queues) ${queue.name}: ${completed} concluído(s) e ${failed} falho(s) antigo(s) removido(s).`);
        }
    }
    return reports;
};

// Executa diretamente se chamado por CLI (`ts-node -r tsconfig-paths/register src/utils/queues/cleanCompletedJobs.ts`)
if (require.main === module) {
    cleanAllQueues()
        .then((reports) => {
            console.log('✅ Filas limpas:', JSON.stringify(reports));
            process.exit(0);
        })
        .catch((err) => {
            console.error('❌ Erro ao limpar filas:', err);
            process.exit(1);
        });
}
