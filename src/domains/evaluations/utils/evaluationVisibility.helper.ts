/**
 * O que o AVALIADOR enxerga da própria avaliação. O motivo do descarte (e quem descartou) é decisão interna do
 * organizador: o avaliador sabe que `discarded` é true, não por quê. Aplicar em toda saída endereçada ao avaliador
 * (leitura própria, listagem "minhas" e o payload da room pessoal); a visão de gestão não passa por aqui.
 */
export const toEvaluatorView = <T extends { discardReason?: unknown; discardedById?: unknown }>(
    evaluation: T,
): Omit<T, "discardReason" | "discardedById"> => {
    const { discardReason: _reason, discardedById: _by, ...rest } = evaluation;
    return rest;
};
