import { v4 as uuidv4 } from "uuid";

/**
 * Gera um ID anônimo simples para substituir dados sensíveis em recursos públicos.
 * Formato: `{prefix}-{uuidShort}`
 * Exemplo: `deleted-a1b2c3d4`
 *
 * @param prefix - Prefixo semântico do recurso (ex: "deleted", "anon")
 * @param uuidLen - Tamanho do sufixo UUID (default: 8)
 */
export function generateResourceId(prefix: string, uuidLen = 8): string {
  const suffix = uuidv4().replace(/-/g, "").slice(0, uuidLen);
  return `${prefix}-${suffix}`;
}

export default generateResourceId;