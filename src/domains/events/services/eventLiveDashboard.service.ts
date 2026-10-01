import { EvaluationsRepository } from "@domains/evaluations/repositories/evaluations.repository";
import { EventLiveDashboardStats } from "../dtos/eventLive.dto";
import { computeLiveDashboard } from "../helpers/eventLive.helper";

/**
 * Contadores do painel do live — compartilhado pelo `GET /live` e pelo `event:progress` (mesma conta nos dois).
 * Módulo próprio, só com repositório + função pura, para o emissor de progresso (chamado de dentro do serviço de
 * avaliações) não puxar o grafo do ciclo de vida.
 */
export const loadLiveDashboard = async (eventId: string): Promise<EventLiveDashboardStats> => {
  const [rows, evaluatorCount] = await Promise.all([
    EvaluationsRepository.aggregateStatusByProjectForEvent(eventId),
    EvaluationsRepository.countDistinctEvaluatorsForEvent(eventId),
  ]);
  return computeLiveDashboard(rows, evaluatorCount);
};
