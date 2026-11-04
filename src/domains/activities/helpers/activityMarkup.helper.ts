/**
 * Marcação inline das mensagens de atividade: `**negrito**` destaca o nome do recurso (evento, formulário,
 * projeto…) em vez de aspas. A mensagem segue sendo uma string simples — quem exibe (front) converte o `**` em
 * <strong>; quem precisa de texto puro (busca, CSV, título) usa `stripActivityMarkup`.
 *
 * Só para mensagens de ATIVIDADE. Notificações têm outro renderizador e continuam com texto puro.
 */

/** Destaca um valor dinâmico. `**` dentro do valor é neutralizado para ele não fechar/abrir o destaque por conta própria. */
export const bold = (value: unknown): string => {
  const text = String(value ?? "").replace(/\*{2,}/g, "*").trim();
  return text ? `**${text}**` : "";
};

/** Remove a marcação e devolve o texto puro. */
export const stripActivityMarkup = (message: string): string => message.replace(/\*\*(.+?)\*\*/g, "$1");
