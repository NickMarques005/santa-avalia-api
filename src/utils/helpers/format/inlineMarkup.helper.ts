/**
 * Marcação inline das mensagens de atividade e de notificação: `**negrito**` destaca o nome do recurso (evento, formulário,
 * projeto…) em vez de aspas. A mensagem segue sendo uma string simples — quem exibe (front) converte o `**` em
 * <strong>; quem precisa de texto puro (busca, CSV, título) usa `stripInlineMarkup`.
 * Push (texto puro do SO) também passa por `stripInlineMarkup`.
 */

/** Destaca um valor dinâmico. `**` dentro do valor é neutralizado para ele não fechar/abrir o destaque por conta própria. */
export const bold = (value: unknown): string => {
  const text = String(value ?? "").replace(/\*{2,}/g, "*").trim();
  return text ? `**${text}**` : "";
};

/** Remove a marcação e devolve o texto puro. */
export const stripInlineMarkup = (message: string): string => message.replace(/\*\*(.+?)\*\*/g, "$1");
