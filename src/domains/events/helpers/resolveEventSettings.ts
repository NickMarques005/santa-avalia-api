import { EventSettings } from "@app-types/features/event/event.settings.types";
import { DefaultEventSettings } from "./defaultEventPermissions";
import { mergeSettingsWithDefaults } from "./normalizeEventSettings";

export type ResolvedEventSettings = typeof DefaultEventSettings;

// `roles` e `permissionPreset` não passam pelo merge: mesclar o mapa de cargos com o default ressuscitaria cargos/permissões
// que o evento removeu (preset "custom"). Mesma regra de eventSettings.service: preset ausente = "custom".
const { roles: _roles, permissionPreset: _preset, ...MERGEABLE_DEFAULTS } = DefaultEventSettings;

/**
 * Única leitura das configurações de um evento: o que está salvo por cima dos defaults. Quem consome nunca repete
 * `settings?.x?.y ?? default`. Tolera documentos antigos (grupo/chave ausente ou legada — as chaves removidas apenas
 * atravessam sem efeito). Espera objeto plano (evento mapeado/lean), não subdocumento do Mongoose.
 */
export const resolveEventSettings = (settings: EventSettings | null | undefined): ResolvedEventSettings => {
  const { roles, permissionPreset, ...saved } = (settings ?? {}) as Record<string, unknown>;
  return {
    ...mergeSettingsWithDefaults(MERGEABLE_DEFAULTS, saved),
    roles: roles ?? {},
    permissionPreset: permissionPreset ?? "custom",
  } as ResolvedEventSettings;
};
