import { describe, expect, it } from "vitest";
import { resolveEventSettings } from "./resolveEventSettings";
import { EventSettingsSchema } from "../validations/event.settings.schema";

describe("resolveEventSettings", () => {
  it("sem settings devolve os defaults (avisos automáticos ligados, evento privado)", () => {
    const resolved = resolveEventSettings(undefined);

    expect(resolved.visibility).toBe("private");
    expect(resolved.notifications.reminders).toEqual({ beforeStart: true, endingSoon: true, pendingEvaluations: true });
    expect(resolved.notifications.notifyRoles).toEqual(["administrador", "gerente"]);
    expect(resolved.permissionPreset).toBe("custom");
    expect(resolved.roles).toEqual({});
  });

  it("o salvo vence o default, por chave, em profundidade", () => {
    const resolved = resolveEventSettings({
      registration: { enabled: true, maxParticipants: 30 },
      notifications: { reminders: { endingSoon: false } },
    });

    expect(resolved.registration).toMatchObject({ enabled: true, maxParticipants: 30, requireApproval: false });
    expect(resolved.notifications.reminders).toEqual({ beforeStart: true, endingSoon: false, pendingEvaluations: true });
  });

  it("null explícito e array vazio não são tratados como ausentes", () => {
    const resolved = resolveEventSettings({
      registration: { enabled: true, registrationDeadline: null },
      notifications: { notifyRoles: [] },
    });

    expect(resolved.registration.registrationDeadline).toBeNull();
    expect(resolved.notifications.notifyRoles).toEqual([]);
  });

  it("não ressuscita cargos removidos: roles e preset vêm só do que está salvo", () => {
    const resolved = resolveEventSettings({ permissionPreset: "strict", roles: { gerente: { canEditEvent: false, canManageMembers: false } } });

    expect(resolved.permissionPreset).toBe("strict");
    expect(Object.keys(resolved.roles)).toEqual(["gerente"]);
  });

  it("evento antigo com chaves removidas não quebra e mantém o resto", () => {
    const legacy = {
      notifications: { pushEnabled: true, digestFrequency: "weekly", emailOnMemberJoined: true },
      collaboration: { presenceEnabled: true, showCursors: true, presence: { edit: false } },
      registration: { enabled: true },
    } as never;

    const resolved = resolveEventSettings(legacy);

    expect(resolved.registration.enabled).toBe(true);
    expect(resolved.notifications.reminders.beforeStart).toBe(true);
    // a chave nova convive com a legada e os demais campos de presença vêm do default
    expect(resolved.collaboration.presence).toEqual({ live: true, edit: false, formBuilder: true });
  });

  it("presença: sem collaboration salvo, as três superfícies ligadas", () => {
    expect(resolveEventSettings({ registration: { enabled: true } }).collaboration.presence).toEqual({
      live: true,
      edit: true,
      formBuilder: true,
    });
  });
});

describe("EventSettingsSchema com chaves legadas", () => {
  it("aceita (não responde 400) e descarta as chaves de notificação removidas", () => {
    const parsed = EventSettingsSchema.safeParse({
      notifications: { pushEnabled: true, digestFrequency: "weekly", emailOnProjectFinalized: true, notifyRoles: ["gerente"] },
    });

    expect(parsed.success).toBe(true);
    if (parsed.success) expect(parsed.data.notifications).toEqual({ notifyRoles: ["gerente"] });
  });

  it("formBuilder: aceita overrides (incl. null = voltar ao pessoal) e descarta as chaves antigas", () => {
    const parsed = EventSettingsSchema.safeParse({
      formBuilder: { requiredFields: ["grade"], allowEditsAfterSubmit: true, maxCollaboratorsPerBuild: 3, autoVersioningEnabled: false, defaultMaxScore: null },
    });

    expect(parsed.success).toBe(true);
    if (parsed.success) expect(parsed.data.formBuilder).toEqual({ autoVersioningEnabled: false, defaultMaxScore: null });
  });

  it("formBuilder: rejeita valor fora do intervalo", () => {
    expect(EventSettingsSchema.safeParse({ formBuilder: { defaultMaxScore: 0 } }).success).toBe(false);
    expect(EventSettingsSchema.safeParse({ formBuilder: { defaultSubmissionMode: "x" } }).success).toBe(false);
  });

  it("inscrição: vagas só inteiras >= 1 e prazo só data válida", () => {
    const parse = (registration: object) => EventSettingsSchema.safeParse({ registration: { enabled: true, ...registration } }).success;

    expect(parse({ maxParticipants: 30, registrationDeadline: "2026-10-20" })).toBe(true);
    expect(parse({ maxParticipants: null, registrationDeadline: null })).toBe(true);
    expect(parse({ maxParticipants: 0 })).toBe(false);
    expect(parse({ maxParticipants: 2.5 })).toBe(false);
    expect(parse({ registrationDeadline: "quando der" })).toBe(false);
    expect(EventSettingsSchema.safeParse({ submissions: { deadline: "2026-99-99" } }).success).toBe(false);
    expect(EventSettingsSchema.safeParse({ submissions: { deadline: "2026-10-20" } }).success).toBe(true);
  });

  it("collaboration: aceita presence e descarta presenceEnabled/showCursors", () => {
    const parsed = EventSettingsSchema.safeParse({
      collaboration: { presenceEnabled: true, showCursors: true, presence: { live: false } },
    });

    expect(parsed.success).toBe(true);
    if (parsed.success) expect(parsed.data.collaboration).toEqual({ presence: { live: false } });
  });
});
