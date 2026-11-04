import { describe, expect, it } from "vitest";
import { Types } from "mongoose";
import { buildAddableEventsFilter, toAddableEventItem } from "./eventAddable.helper";

const viewerId = new Types.ObjectId();

describe("buildAddableEventsFilter", () => {
  it("aceita organizador ou membro com canManageMembers no papel dele", () => {
    const filter = buildAddableEventsFilter(viewerId, "gerente");
    expect(filter.$or).toEqual([
      { organizerIds: viewerId },
      { memberIds: viewerId, "settings.roles.gerente.canManageMembers": true },
    ]);
  });

  it("papel ausente ou fora do formato de identificador cai só no ramo de organizador", () => {
    expect(buildAddableEventsFilter(viewerId, undefined).$or).toEqual([{ organizerIds: viewerId }]);
    expect(buildAddableEventsFilter(viewerId, "a.b$c").$or).toEqual([{ organizerIds: viewerId }]);
  });

  it("exclui eventos apagados, arquivados e terminados", () => {
    const filter = buildAddableEventsFilter(viewerId, "gerente");
    expect(filter.isDeleted).toEqual({ $ne: true });
    expect(filter.isArchived).toEqual({ $ne: true });
    expect(filter.status).toEqual({ $nin: ["closed", "completed", "cancelled"] });
  });

  it("busca por nome escapa os metacaracteres do regex", () => {
    const filter = buildAddableEventsFilter(viewerId, "gerente", " feira (2026)+ ");
    expect(filter.name).toEqual({ $regex: "feira \\(2026\\)\\+", $options: "i" });
    expect(buildAddableEventsFilter(viewerId, "gerente", "   ").name).toBeUndefined();
  });
});

describe("toAddableEventItem", () => {
  const targetId = new Types.ObjectId().toString();
  const baseDoc = (overrides: Record<string, unknown> = {}) => ({
    _id: new Types.ObjectId(),
    name: "Feira de Ciências",
    status: "upcoming",
    image: { url: "https://img/x.png" },
    period: { startDate: "2026-11-01", endDate: "" },
    memberIds: [new Types.ObjectId()],
    settings: {},
    ...overrides,
  });

  it("evento livre: modo invite por padrão e direct com allowDirectAdd", () => {
    const invite = toAddableEventItem(baseDoc(), targetId, new Map());
    expect(invite).toMatchObject({
      name: "Feira de Ciências",
      imageUrl: "https://img/x.png",
      startDate: "2026-11-01",
      endDate: null,
      mode: "invite",
      blockedReason: null,
    });

    const direct = toAddableEventItem(
      baseDoc({ settings: { registration: { allowDirectAdd: true } } }),
      targetId,
      new Map(),
    );
    expect(direct.mode).toBe("direct");
  });

  it("alvo que já é membro vem bloqueado e tem prioridade sobre convite pendente", () => {
    const doc = baseDoc({ memberIds: [new Types.ObjectId(targetId)] });
    const pending = new Map([[String(doc._id), "pending_invite" as const]]);
    expect(toAddableEventItem(doc, targetId, pending).blockedReason).toBe("already_member");
  });

  it("convite ou solicitação pendente bloqueiam o evento", () => {
    const doc = baseDoc();
    expect(
      toAddableEventItem(doc, targetId, new Map([[String(doc._id), "pending_invite" as const]])).blockedReason,
    ).toBe("pending_invite");
    expect(
      toAddableEventItem(doc, targetId, new Map([[String(doc._id), "pending_request" as const]])).blockedReason,
    ).toBe("pending_request");
  });

  it("evento sem imagem e sem período não quebra", () => {
    const item = toAddableEventItem(baseDoc({ image: null, period: undefined }), targetId, new Map());
    expect(item.imageUrl).toBeNull();
    expect(item.startDate).toBeNull();
  });
});
