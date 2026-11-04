import { describe, expect, it, vi } from "vitest";
import { Types } from "mongoose";

vi.mock("../models/notification.model", () => ({ NotificationModel: {} }));

import { buildUserQuery } from "./notification.repository";

const userId = new Types.ObjectId();

describe("buildUserQuery", () => {
  it("lista global: exclui os avisos do andamento do evento (liveOnly) e respeita tipos e leitura", () => {
    expect(buildUserQuery(userId, { types: ["event"], isRead: false })).toEqual({
      userId,
      read: false,
      liveOnly: { $ne: true },
      type: { $in: ["event"] },
    });
    expect(buildUserQuery(userId)).toEqual({ userId, liveOnly: { $ne: true } });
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
