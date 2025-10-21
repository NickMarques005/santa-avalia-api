
import { EventSettings } from "@app-types/features/event/event.settings.types";
import { BadRequestError } from "@utils/errors";
import { DefaultEventSettings } from "./defaultEventPermissions";
import { EventSettingsSchema } from "../validations/event.settings.schema";

/**
 * Merge profundo controlado:
 * - Se `src` tem undefined para uma propriedade, preservamos target.
 * - Arrays são substituídos (não mesclados).
 * - Objetos são profundamente mesclados.
 */
function mergeSettingsWithDefaults(target: any, src: any): any {
  if (src === undefined) return target;
  if (src === null) return src; // explicit null overrides
  if (Array.isArray(src)) return src.slice();
  if (typeof src !== "object" || src === null) return src;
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
 * Valida e normaliza `settings`.
 * - Se settings === undefined/null => retorna DefaultEventSettings (clonado).
 * - Se presente: valida com Zod; em seguida aplica defaults (mergeDeep)
 * - Lança BadRequestError se invalid.
 */
export function normalizeEventSettings(raw: unknown): EventSettings {
  // se não providenciado uma configuração -> retorna configuração default (clonada)
  if (raw === undefined || raw === null) {
    return JSON.parse(JSON.stringify(DefaultEventSettings)) as EventSettings;
  }

  // valida shape com Zod
  const parsed = EventSettingsSchema.safeParse(raw);
  if (!parsed.success) {
    // ZodError possui .issues (array de ZodIssue)
    const issues = parsed.error.issues.map((e) => {
      const path = e.path.length ? e.path.join(".") : "<root>";
      return `${path}: ${e.message}`;
    }).join("; ");
    throw new BadRequestError(`Event settings inválido: ${issues}`);
  }

  // merge defaults -> parsed.data
  const merged = mergeSettingsWithDefaults(JSON.parse(JSON.stringify(DefaultEventSettings)), parsed.data);

  return merged as EventSettings;
}