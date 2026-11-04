import mongoose from "mongoose";
import { HeadBucketCommand } from "@aws-sdk/client-s3";
import { ENV } from "../../../config/environment";
import { getRedisDatabase } from "@resources/database/redis/redis.connection";
import { getRegisteredQueues } from "@resources/queues/queueFactory";
import { r2Client } from "@resources/storage/config/r2Client.config";
import { getSocketIO } from "@resources/socket";
import {
  buildRedisHealthSnapshot,
  evaluateRedisHealth,
  type RedisHealthFinding,
  type RedisHealthSnapshot,
} from "@resources/maintenance/redisHealth";
import { AppLogModel } from "@domains/logs/models/appLog.model";

export type SystemStatus = "healthy" | "warning" | "critical";
export type ServiceStatus = "ok" | "slow" | "down";

export interface ServiceCheck {
  key: "database" | "redis" | "storage";
  label: string;
  status: ServiceStatus;
  latencyMs: number | null;
  detail: string | null;
}

export interface QueueSnapshot {
  name: string;
  waiting: number;
  active: number;
  delayed: number;
  failed: number;
}

export interface SystemHealth {
  status: SystemStatus;
  statusLabel: string;
  checkedAt: string;
  services: ServiceCheck[];
  redis: { snapshot: RedisHealthSnapshot | null; findings: RedisHealthFinding[] };
  queues: QueueSnapshot[];
  process: {
    uptimeSeconds: number;
    nodeVersion: string;
    environment: string;
    rssBytes: number;
    heapUsedBytes: number;
    heapTotalBytes: number;
    socketClients: number | null;
  };
  errors24h: number;
  warnings24h: number;
}

const CHECK_TIMEOUT_MS = 5_000;
const SLOW_MS = 1_500;

/** Mede uma sonda; erro ou estouro de tempo vira `down` com o motivo (nunca lança). */
const probe = async (
  key: ServiceCheck["key"],
  label: string,
  run: () => Promise<unknown>,
): Promise<ServiceCheck> => {
  const startedAt = Date.now();
  try {
    await Promise.race([
      run(),
      new Promise((_, reject) => setTimeout(() => reject(new Error("sem resposta em 5 s")), CHECK_TIMEOUT_MS).unref()),
    ]);
    const latencyMs = Date.now() - startedAt;
    return { key, label, status: latencyMs >= SLOW_MS ? "slow" : "ok", latencyMs, detail: null };
  } catch (err) {
    return { key, label, status: "down", latencyMs: null, detail: err instanceof Error ? err.message : "falha desconhecida" };
  }
};

const readRedisHealth = async (): Promise<SystemHealth["redis"]> => {
  try {
    const redis = getRedisDatabase();
    const [memory, persistence] = await Promise.all([redis.info("memory"), redis.info("persistence")]);
    const snapshot = buildRedisHealthSnapshot(memory, persistence, ENV.REDIS_MAX_MEMORY_MB);
    return { snapshot, findings: evaluateRedisHealth(snapshot) };
  } catch {
    return { snapshot: null, findings: [] };
  }
};

const readQueues = async (): Promise<QueueSnapshot[]> => {
  const queues = getRegisteredQueues();
  const snapshots = await Promise.all(
    queues.map(async (queue) => {
      try {
        const counts = await queue.getJobCounts("waiting", "active", "delayed", "failed");
        return { name: queue.name, waiting: counts.waiting ?? 0, active: counts.active ?? 0, delayed: counts.delayed ?? 0, failed: counts.failed ?? 0 };
      } catch {
        return { name: queue.name, waiting: 0, active: 0, delayed: 0, failed: 0 };
      }
    }),
  );
  return snapshots.sort((a, b) => b.failed - a.failed || a.name.localeCompare(b.name));
};

const readSocketClients = (): number | null => {
  try {
    return getSocketIO().of("/").sockets.size;
  } catch {
    return null;
  }
};

const countRecentLogs = async (): Promise<{ errors: number; warnings: number }> => {
  try {
    const since = new Date(Date.now() - 24 * 60 * 60 * 1000);
    const rows = await AppLogModel.aggregate<{ _id: string; count: number }>([
      { $match: { createdAt: { $gte: since }, level: { $in: ["error", "warn"] } } },
      { $group: { _id: "$level", count: { $sum: 1 } } },
    ]).exec();
    return { errors: rows.find((row) => row._id === "error")?.count ?? 0, warnings: rows.find((row) => row._id === "warn")?.count ?? 0 };
  } catch {
    return { errors: 0, warnings: 0 };
  }
};

const ERRORS_WARNING_THRESHOLD = 5;
const FAILED_JOBS_WARNING_THRESHOLD = 5;

const resolveStatus = (input: {
  services: ServiceCheck[];
  redis: SystemHealth["redis"];
  queues: QueueSnapshot[];
  errors24h: number;
}): { status: SystemStatus; statusLabel: string } => {
  const failedJobs = input.queues.reduce((total, queue) => total + queue.failed, 0);

  if (input.services.some((service) => service.status === "down") || input.redis.findings.some((finding) => finding.level === "critical")) {
    return { status: "critical", statusLabel: "Há serviços com falha" };
  }
  if (
    input.services.some((service) => service.status === "slow") ||
    input.redis.findings.some((finding) => finding.level === "warn") ||
    input.errors24h >= ERRORS_WARNING_THRESHOLD ||
    failedJobs >= FAILED_JOBS_WARNING_THRESHOLD
  ) {
    return { status: "warning", statusLabel: "Sistema com atenção" };
  }
  return { status: "healthy", statusLabel: "Sistema operando normalmente" };
};

export const adminSystemService = {
  async getHealth(): Promise<SystemHealth> {
    const bucket = process.env.R2_BUCKET_NAME ?? "";
    const [services, redis, queues, logs] = await Promise.all([
      Promise.all([
        probe("database", "Banco de dados (MongoDB)", () => mongoose.connection.db!.admin().ping()),
        probe("redis", "Redis (filas e cache)", () => getRedisDatabase().ping()),
        probe("storage", "Armazenamento de arquivos (R2)", () => r2Client.send(new HeadBucketCommand({ Bucket: bucket }))),
      ]),
      readRedisHealth(),
      readQueues(),
      countRecentLogs(),
    ]);

    const memory = process.memoryUsage();
    return {
      ...resolveStatus({ services, redis, queues, errors24h: logs.errors }),
      checkedAt: new Date().toISOString(),
      services,
      redis,
      queues,
      process: {
        uptimeSeconds: Math.round(process.uptime()),
        nodeVersion: process.version,
        environment: process.env.NODE_ENV ?? "development",
        rssBytes: memory.rss,
        heapUsedBytes: memory.heapUsed,
        heapTotalBytes: memory.heapTotal,
        socketClients: readSocketClients(),
      },
      errors24h: logs.errors,
      warnings24h: logs.warnings,
    };
  },
};
