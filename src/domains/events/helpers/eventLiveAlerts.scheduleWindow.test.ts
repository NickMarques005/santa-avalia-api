import { describe, expect, it } from "vitest";
import { EvaluationStatus } from "@app-types/models/evaluation.model.types";
import { LiveEvaluationGroup } from "../dtos/eventLiveEvaluations.dto";
import { LiveAlertsInput, deriveLiveAlerts } from "./eventLiveAlerts.helper";

/** Alerta "schedule_outside_window": horário marcado do avaliador fora da janela da sessão (sessão trocada/sincronizada depois). */

const NOW = new Date("2026-10-10T12:00:00.000Z");
const MIN = 60_000;
const at = (offsetMin: number) => new Date(NOW.getTime() + offsetMin * MIN).toISOString();

interface Row {
  evaluatorId: string;
  scheduledAt: string | null;
  status?: EvaluationStatus | null;
}

const makeGroup = (opts: {
  state: "active" | "future" | "ended";
  startMin: number;
  endMin: number;
  rows: Row[];
  restrictedToSessionPeriod?: boolean;
  title?: string;
}): LiveEvaluationGroup => ({
  occurrence: { id: "s1", eventId: "ev1", slotId: null, startsAt: at(opts.startMin), endsAt: at(opts.endMin), status: "scheduled", meta: opts.title ? { title: opts.title } : null },
  temporalState: opts.state,
  isUnassigned: false,
  projects: [
    {
      projectId: "p1",
      projectName: "Robô",
      projectImageUrl: null,
      disciplines: [],
      formAssignments: [
        {
          formAssignment: {
            id: "fa1",
            formId: "f1",
            projectId: "p1",
            eventId: "ev1",
            gradedEvaluators: opts.rows.map((r) => ({ userId: r.evaluatorId, name: `Av ${r.evaluatorId}`, role: "evaluator", scheduledAt: r.scheduledAt })),
            accessMode: "restricted",
            restrictedToSessionPeriod: opts.restrictedToSessionPeriod ?? true,
            relativeWeight: null,
            createdAt: at(-500),
          },
          formName: "Rubrica",
          aggregateStatus: "scheduled",
          evaluators: opts.rows.map((r) => ({
            evaluator: { userId: r.evaluatorId, name: `Av ${r.evaluatorId}`, role: "evaluator", scheduledAt: r.scheduledAt },
            evaluation: r.status
              ? {
                  id: `e-${r.evaluatorId}`,
                  contextType: "event" as const,
                  eventId: "ev1",
                  formId: "f1",
                  projectId: "p1",
                  formAssignmentId: "fa1",
                  evaluatorId: r.evaluatorId,
                  round: 1,
                  status: r.status,
                  scheduledAt: r.scheduledAt,
                  lockedAt: null,
                  lockedById: null,
                  createdAt: at(-100),
                  updatedAt: at(-10),
                }
              : null,
          })),
        },
      ],
    },
  ],
});

const run = (groups: LiveEvaluationGroup[], overrides: Partial<LiveAlertsInput> = {}) =>
  deriveLiveAlerts({ now: NOW, eventStatus: "in_progress", groups, presence: { onlineIds: new Set(), lastSeenAt: {} }, ...overrides }).filter(
    (alert) => alert.kind === "schedule_outside_window",
  );

describe("alerta schedule_outside_window", () => {
  it("horário depois do fim da sessão ⇒ 1 aviso com a contagem de avaliadores e vínculos", () => {
    const alerts = run([
      makeGroup({
        state: "active",
        startMin: -30,
        endMin: 30,
        title: "Manhã",
        rows: [
          { evaluatorId: "a", scheduledAt: at(120) },
          { evaluatorId: "b", scheduledAt: at(0) },
        ],
      }),
    ]);

    expect(alerts).toHaveLength(1);
    expect(alerts[0]).toMatchObject({
      id: "schedule_outside_window:s1",
      severity: "warning",
      data: { sessionId: "s1", evaluators: 1, total: 1, items: [{ evaluatorId: "a", formAssignmentId: "fa1" }] },
    });
    expect(alerts[0].message).toContain("Manhã");
  });

  it("horário antes do início também conta, e sessão futura entra", () => {
    const alerts = run([makeGroup({ state: "future", startMin: 60, endMin: 120, rows: [{ evaluatorId: "a", scheduledAt: at(10) }] })]);
    expect(alerts).toHaveLength(1);
  });

  it("dentro da janela (inclusive nas bordas) não alerta", () => {
    const alerts = run([
      makeGroup({
        state: "active",
        startMin: -30,
        endMin: 30,
        rows: [
          { evaluatorId: "a", scheduledAt: at(-30) },
          { evaluatorId: "b", scheduledAt: at(30) },
          { evaluatorId: "c", scheduledAt: null },
        ],
      }),
    ]);
    expect(alerts).toHaveLength(0);
  });

  it("avaliação já concluída/encerrada é ignorada; a pendente conta", () => {
    const alerts = run([
      makeGroup({
        state: "active",
        startMin: -30,
        endMin: 30,
        rows: [
          { evaluatorId: "done", scheduledAt: at(500), status: "completed" },
          { evaluatorId: "noshow", scheduledAt: at(500), status: "no_show" },
          { evaluatorId: "open", scheduledAt: at(500), status: "available" },
        ],
      }),
    ]);
    expect(alerts).toHaveLength(1);
    expect(alerts[0].data).toMatchObject({ evaluators: 1, items: [{ evaluatorId: "open" }] });
  });

  it("vínculo não restrito à sessão não alerta (a sessão é só informativa)", () => {
    const alerts = run([makeGroup({ state: "active", startMin: -30, endMin: 30, restrictedToSessionPeriod: false, rows: [{ evaluatorId: "a", scheduledAt: at(500) }] })]);
    expect(alerts).toHaveLength(0);
  });

  it("sessão encerrada não alerta aqui (já é `evaluations_overdue`) e evento fora de andamento não gera nada", () => {
    expect(run([makeGroup({ state: "ended", startMin: -120, endMin: -60, rows: [{ evaluatorId: "a", scheduledAt: at(500) }] })])).toHaveLength(0);
    expect(run([makeGroup({ state: "active", startMin: -30, endMin: 30, rows: [{ evaluatorId: "a", scheduledAt: at(500) }] })], { eventStatus: "upcoming" })).toHaveLength(0);
  });

  it("lista no máximo 10 itens mas informa o total", () => {
    const rows = Array.from({ length: 13 }, (_, i) => ({ evaluatorId: `e${i}`, scheduledAt: at(500) }));
    const [alert] = run([makeGroup({ state: "active", startMin: -30, endMin: 30, rows })]);
    expect(alert.data).toMatchObject({ total: 13, evaluators: 13 });
    expect((alert.data as { items: unknown[] }).items).toHaveLength(10);
  });
});
