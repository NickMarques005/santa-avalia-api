import { describe, expect, it, vi } from "vitest";
import { Types } from "mongoose";

vi.mock("../models/notification.model", () => ({ NotificationModel: {} }));

import { buildUserQuery } from "./notification.repository";

const userId = new Types.ObjectId();

describe("buildUserQuery", () => {
  it("lista global: exclui os avisos do andamento do evento (liveOnly) e respeita leitura", () => {
    expect(buildUserQuery(userId, { isRead: false })).toEqual({ userId, read: false, liveOnly: { $ne: true } });
    expect(buildUserQuery(userId)).toEqual({ userId, liveOnly: { $ne: true } });
  });

  it("aba: filtra pelo trigger salvo e, nas antigas sem trigger, pelo type", () => {
    const [byTrigger, legacy] = buildUserQuery(userId, { group: "evaluations" }).$or as any[];
    expect(byTrigger.trigger.$in).toContain("evaluation_assigned");
    expect(byTrigger.trigger.$in).not.toContain("event_started");
    expect(legacy).toEqual({ trigger: { $exists: false }, type: { $in: [] } });

    const [reqByTrigger, reqLegacy] = buildUserQuery(userId, { group: "requests" }).$or as any[];
    expect(reqByTrigger.trigger.$in).toEqual(
      expect.arrayContaining(["event_invitation_received", "event_invitation_resolved", "admin_request_resolved"]),
    );
    expect(reqLegacy.type.$in).toEqual(expect.arrayContaining(["solicitation", "event_invitation", "event_entry_request"]));

    const [, othersLegacy] = buildUserQuery(userId, { group: "others" }).$or as any[];
    expect(othersLegacy.type.$in).toEqual(expect.arrayContaining(["task", "account"]));
    expect(othersLegacy.type.$in).not.toContain("event");
  });

  it("painel do evento: avisos `event` daquele evento (inclui liveOnly), sem marcos/fases — exceto o 'evento começou'", () => {
    const query = buildUserQuery(userId, { eventId: "507f1f77bcf86cd799439011", isRead: false });

    expect(query).toEqual({
      userId,
      read: false,
      type: "event",
      "content.eventId": "507f1f77bcf86cd799439011",
      $or: [{ "content.metadata.progressKey": { $exists: false } }, { "content.metadata.kind": "event_started" }],
    });
    expect(query).not.toHaveProperty("liveOnly");
  });
});
