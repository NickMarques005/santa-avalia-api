import { IFormSettings } from "@app-types/models/form.model.types";
import { BadRequestError } from "@utils/errors";
import { DEFAULT_FORM_SETTINGS } from "./defaultFormSettings";
import { FormSettingsSchema } from "../validations/form.settings.schema";

/**
 * Merge profundo controlado (mesmo padrão de normalizeEventSettings.ts):
 * - Se `src` tem undefined para uma propriedade, preservamos target.
 * - Arrays são substituídos (não mesclados).
 * - Objetos são profundamente mesclados.
 */
function mergeSettingsWithDefaults(target: any, src: any): any {
  if (src === undefined) return target;
  if (src === null) return src;
  if (Array.isArray(src)) return src.slice();
  if (typeof src !== "object") return src;
  const out = { ...(target ?? {}) };
  for (const key of Object.keys(src)) {
    const sv = src[key];
    const tv = (target ?? {})[key];
    if (sv === undefined) {
      out[key] = tv;
    } else if (sv === null) {
      out[key] = null;
    } else if (Array.isArray(sv)) {
      out[key] = sv.slice();
    } else if (typeof sv === "object") {
      out[key] = mergeSettingsWithDefaults(tv, sv);
    } else {
      out[key] = sv;
    }
  }
  return out;
}

/**
 * Valida e normaliza `settings` de Form.
 * - raw undefined/null => retorna `base` clonado (DEFAULT_FORM_SETTINGS na
 *   criação, settings atual do form na edição).
 * - raw presente: valida shape (parcial, em qualquer nível) com Zod e faz
 *   merge profundo sobre `base` — nunca persiste um documento com sub-objeto
 *   de settings faltando.
 * Lança BadRequestError se o shape for inválido.
 */
export function normalizeFormSettings(
  raw: unknown,
  base: IFormSettings = DEFAULT_FORM_SETTINGS,
): IFormSettings {
  if (raw === undefined || raw === null) {
    return JSON.parse(JSON.stringify(base)) as IFormSettings;
  }

  const parsed = FormSettingsSchema.safeParse(raw);
  if (!parsed.success) {
    const issues = parsed.error.issues
      .map((e) => `${e.path.length ? e.path.join(".") : "<root>"}: ${e.message}`)
      .join("; ");
    throw new BadRequestError(`Configurações de formulário inválidas: ${issues}`);
  }

  return mergeSettingsWithDefaults(JSON.parse(JSON.stringify(base)), parsed.data) as IFormSettings;
}
