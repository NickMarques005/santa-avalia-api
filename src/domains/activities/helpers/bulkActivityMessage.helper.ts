/**
 * Mensagem única para uma EventActivity que resume uma operação em lote
 * (bulk delete/archive) — nunca 1 linha por item excluído/arquivado. Ex.:
 * "Foi removido 1 formulário do evento." / "Foram removidos 3 formulários
 * do evento."
 */
export const buildBulkActivityMessage = (
  count: number,
  singularNoun: string,
  pluralNoun: string,
  participleSingular: string,
  participlePlural: string,
): string =>
  count === 1
    ? `Foi ${participleSingular} 1 ${singularNoun} do evento.`
    : `Foram ${participlePlural} ${count} ${pluralNoun} do evento.`;
