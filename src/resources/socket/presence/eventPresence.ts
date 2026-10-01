import { getRedisDatabase } from "@resources/database/redis/redis.connection";
import { createEventPresenceStore } from "./eventPresence.store";

/** Instância da API: presença no Redis geral (`general-cache`, conexão compartilhada — nunca abrir outra aqui). */
export const eventPresence = createEventPresenceStore({ redis: getRedisDatabase });
