
import { EventSettings } from "@app-types/features/event/event.settings.types";
import { BadRequestError } from "@utils/errors";
import { DefaultEventSettings, expandPermissionPreset } from "./defaultEventPermissions";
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

  // permissionPreset, quando presente, vira a BASE de "roles" pro merge (troca
  // o default inteiro, não faz merge dentro dele): assim "custom" (mapa vazio)
  // realmente zera os defaults em vez de ser reabsorvido por eles no merge
  // seguinte, e um "roles" explícito enviado junto ainda pode sobrepor
  // pontualmente o preset escolhido (roles > preset — só vale na criação;
  // depois de criado, eventSettings.service.ts trava isso quando o preset
  // salvo não é "custom"). O campo agora É persistido (fica em `data`, não é
  // mais descartado) — é o que permite a edição saber qual preset o evento
  // nasceu com.
  const { permissionPreset, ...data } = parsed.data;
  const baseDefaults = JSON.parse(JSON.stringify(DefaultEventSettings));
  if (permissionPreset) {
    baseDefaults.roles = expandPermissionPreset(permissionPreset);
  }

  // merge defaults -> data (permissionPreset via defaults se ausente no input)
  const merged = mergeSettingsWithDefaults(baseDefaults, {
    ...data,
    permissionPreset: permissionPreset ?? baseDefaults.permissionPreset,
  });

  return merged as EventSettings;
}