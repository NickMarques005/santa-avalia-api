import { describe, expect, it } from "vitest";
import { resolveNoShowUndoBlock, resolvePresentationNoShowUndoBlock } from "./noShowUndo.helper";

const SELF = "507f1f77bcf86cd799439011";
const window = { startsAt: new Date("2026-11-06T10:00:00Z"), endsAt: new Date("2026-11-06T12:00:00Z") };
const base = {
    status: "no_show" as const,
    noShowById: SELF,
    noShowAt: new Date("2026-11-06T10:30:00Z"),
    selfId: SELF,
    event: { status: "in_progress", isArchived: false },
    isMember: true,
    session: { restricted: true, window },
    now: new Date("2026-11-06T11:00:00Z"),
};

describe("resolveNoShowUndoBlock", () => {
    it("quem marcou, dentro da sessão: pode desfazer", () => {
        expect(resolveNoShowUndoBlock(base)).toBeNull();
    });

    it("marcado pela gestão: 403 NO_SHOW_UNDO_FORBIDDEN", () => {
        expect(resolveNoShowUndoBlock({ ...base, noShowById: "outro" })).toMatchObject({ httpStatus: 403, code: "NO_SHOW_UNDO_FORBIDDEN" });
        expect(resolveNoShowUndoBlock({ ...base, noShowById: null })).toMatchObject({ code: "NO_SHOW_UNDO_FORBIDDEN" });
    });

    it("não está como não compareceu: 409", () => {
        expect(resolveNoShowUndoBlock({ ...base, status: "available" })).toMatchObject({ code: "EVALUATION_NOT_NO_SHOW" });
    });

    it("sessão terminou: 409 NO_SHOW_UNDO_EXPIRED", () => {
        expect(resolveNoShowUndoBlock({ ...base, now: new Date("2026-11-06T12:01:00Z") })).toMatchObject({ code: "NO_SHOW_UNDO_EXPIRED" });
    });

    it("marcado já depois do fim da sessão (atrasada): pode desfazer enquanto o evento roda", () => {
        const late = { ...base, noShowAt: new Date("2026-11-06T12:30:00Z"), now: new Date("2026-11-06T13:00:00Z") };
        expect(resolveNoShowUndoBlock(late)).toBeNull();
    });

    it("vínculo sem restrição de sessão: vale até o fim do evento", () => {
        const free = { ...base, session: { restricted: false, window }, now: new Date("2026-11-06T18:00:00Z") };
        expect(resolveNoShowUndoBlock(free)).toBeNull();
    });

    it("evento encerrado ou saiu do evento: bloqueado", () => {
        expect(resolveNoShowUndoBlock({ ...base, event: { status: "closed", isArchived: false } })).toMatchObject({ httpStatus: 409 });
        expect(resolveNoShowUndoBlock({ ...base, isMember: false })).toMatchObject({ httpStatus: 403, code: "EVALUATOR_NOT_EVENT_MEMBER" });
    });
});

describe("resolvePresentationNoShowUndoBlock", () => {
  const base = {
    status: "no_show" as const,
    noShowById: "u1",
    selfId: "u1",
    presentationStatus: "in_progress" as const,
    isParticipant: true,
    canManage: false,
  };

  it("quem marcou desfaz com a apresentação em andamento", () => {
    expect(resolvePresentationNoShowUndoBlock(base)).toBeNull();
  });

  it("apresentação fora de andamento bloqueia, até para a gestão", () => {
    expect(resolvePresentationNoShowUndoBlock({ ...base, presentationStatus: "finished" })?.code).toBe("PRESENTATION_NOT_IN_PROGRESS");
    expect(resolvePresentationNoShowUndoBlock({ ...base, presentationStatus: "finished", canManage: true })?.code).toBe("PRESENTATION_NOT_IN_PROGRESS");
  });

  it("outra pessoa só desfaz se gerencia a apresentação", () => {
    expect(resolvePresentationNoShowUndoBlock({ ...base, selfId: "u2" })?.code).toBe("NO_SHOW_UNDO_FORBIDDEN");
    expect(resolvePresentationNoShowUndoBlock({ ...base, selfId: "u2", canManage: true })).toBeNull();
  });

  it("quem saiu da apresentação não desfaz", () => {
    expect(resolvePresentationNoShowUndoBlock({ ...base, isParticipant: false })?.code).toBe("EVALUATOR_NOT_PRESENTATION_MEMBER");
  });

  it("só vale para avaliação marcada", () => {
    expect(resolvePresentationNoShowUndoBlock({ ...base, status: "available" })?.code).toBe("EVALUATION_NOT_NO_SHOW");
  });
});
