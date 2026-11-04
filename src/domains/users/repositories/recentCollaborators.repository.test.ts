import { beforeEach, describe, expect, it, vi } from "vitest";
import { Types } from "mongoose";

interface Membership {
  _id: Types.ObjectId;
  eventId: Types.ObjectId;
  userId: Types.ObjectId;
  joinedAt: Date;
}
interface EventRow {
  _id: Types.ObjectId;
  name: string;
  slug: string;
  createdAt: Date;
  organizerIds: Types.ObjectId[];
  hidden?: boolean;
}
interface UserRow {
  _id: Types.ObjectId;
  uid: string;
  name: string;
  username: string;
  isPrivate?: boolean;
}

const db = vi.hoisted(() => ({
  memberships: [] as Membership[],
  events: [] as EventRow[],
  users: [] as UserRow[],
  membershipFinds: 0,
}));

// Query encadeável mínima: só o que o repositório usa (sort/limit/select/lean).
const chain = <T>(compute: (limit: number) => T[]) => {
  let max = Infinity;
  const query = {
    sort: () => query,
    limit: (n: number) => ((max = n), query),
    select: () => query,
    lean: () => Promise.resolve(compute(max)),
  };
  return query;
};

// Cursor por (campo, _id) como o repositório monta: { $or: [{ f: { $lt } }, { f, _id: { $lt } }] }.
const afterCursor = <T extends { _id: Types.ObjectId }>(rows: T[], field: keyof T, filter: any): T[] => {
  const or = filter?.$or;
  if (!or) return rows;
  const at = or[1][field].getTime();
  const id = String(or[1]._id.$lt);
  return rows.filter((row) => {
    const t = (row[field] as unknown as Date).getTime();
    return t < at || (t === at && String(row._id) < id);
  });
};
const desc = <T extends { _id: Types.ObjectId }>(rows: T[], field: keyof T) =>
  [...rows].sort(
    (a, b) =>
      (b[field] as unknown as Date).getTime() - (a[field] as unknown as Date).getTime() ||
      String(b._id).localeCompare(String(a._id)),
  );

vi.mock("@domains/events/models/eventMembership.model", () => ({
  EventMembershipModel: {
    find: (filter: any) => {
      db.membershipFinds += 1;
      return chain((max) => afterCursor(desc(db.memberships, "joinedAt"), "joinedAt", filter).slice(0, max));
    },
  },
}));
vi.mock("@domains/events/models/event.model", () => ({
  AcademicEventModel: {
    find: (filter: any) =>
      chain((max) => {
        const visible = db.events.filter((event) => !event.hidden);
        if (filter._id?.$in) {
          const ids = new Set(filter._id.$in.map(String));
          return visible.filter((event) => ids.has(String(event._id)));
        }
        return afterCursor(desc(visible, "createdAt"), "createdAt", filter).slice(0, max);
      }),
  },
}));
vi.mock("../models/user.model", () => ({
  UserModel: {
    find: (filter: any) =>
      chain(() => {
        const ids = new Set(filter._id.$in.map(String));
        return db.users.filter((user) => ids.has(String(user._id)) && !user.isPrivate);
      }),
  },
}));
vi.mock("@domains/public/helpers/publicVisibility.helper", () => ({ buildPublicEventFilter: () => ({}) }));

import { findRecentCollaboratorsLean } from "./recentCollaborators.repository";

const oid = () => new Types.ObjectId();
const day = (n: number) => new Date(Date.UTC(2026, 0, n));
const user = (name: string, extra: Partial<UserRow> = {}): UserRow => ({
  _id: oid(),
  uid: `uid-${name}`,
  name,
  username: name.toLowerCase(),
  ...extra,
});
const event = (name: string, createdAt: Date, organizerIds: Types.ObjectId[] = [], extra: Partial<EventRow> = {}): EventRow => ({
  _id: oid(),
  name,
  slug: name.toLowerCase(),
  createdAt,
  organizerIds,
  ...extra,
});
const join = (e: EventRow, u: UserRow, joinedAt: Date): Membership => ({
  _id: oid(),
  eventId: e._id,
  userId: u._id,
  joinedAt,
});

beforeEach(() => {
  db.memberships = [];
  db.events = [];
  db.users = [];
  db.membershipFinds = 0;
});

describe("findRecentCollaboratorsLean", () => {
  it("junta membros (data de entrada) e organizadores (data de criação do evento), do mais recente ao mais antigo", async () => {
    const [ana, bia, caio] = [user("Ana"), user("Bia"), user("Caio")];
    const feira = event("Feira", day(10), [caio._id]);
    const mostra = event("Mostra", day(2));
    db.events = [feira, mostra];
    db.users = [ana, bia, caio];
    db.memberships = [join(mostra, ana, day(20)), join(feira, bia, day(15))];

    const result = await findRecentCollaboratorsLean({ limit: 11 });

    expect(result.map((r) => r.name)).toEqual(["Ana", "Bia", "Caio"]);
    expect(result[0].recentEvents).toEqual([{ id: String(mostra._id), name: "Mostra", slug: "mostra" }]);
  });

  it("ignora evento oculto e perfil privado sem esvaziar a lista (continua varrendo)", async () => {
    const oculto = event("Oculto", day(30), [], { hidden: true });
    const aberto = event("Aberto", day(5));
    const privado = user("Priv", { isPrivate: true });
    const ana = user("Ana");
    db.events = [oculto, aberto];
    db.users = [privado, ana, ...Array.from({ length: 5 }, (_, i) => user(`U${i}`))];
    // As 150 entradas mais novas são todas de evento oculto ou perfil privado: ocupam 2 lotes inteiros.
    db.memberships = [
      ...Array.from({ length: 150 }, (_, i) => join(oculto, db.users[(i % 5) + 2], day(25))),
      join(aberto, privado, day(20)),
      join(aberto, ana, day(10)),
    ];

    const result = await findRecentCollaboratorsLean({ limit: 12 });

    expect(result.map((r) => r.name)).toEqual(["Ana"]);
  });

  it("não varre tudo: para assim que junta pessoas suficientes", async () => {
    const aberto = event("Aberto", day(5));
    const people = Array.from({ length: 250 }, (_, i) => user(`P${i}`));
    db.events = [aberto];
    db.users = people;
    db.memberships = people.map((p, i) => join(aberto, p, new Date(Date.UTC(2026, 0, 1, 0, i))));

    const result = await findRecentCollaboratorsLean({ limit: 13 });

    expect(result).toHaveLength(13);
    expect(db.membershipFinds).toBe(1);
  });

  it("tira a própria pessoa logada e reaproveita o cache do mesmo visitante", async () => {
    const [ana, bia] = [user("Ana"), user("Bia")];
    const feira = event("Feira", day(10));
    db.events = [feira];
    db.users = [ana, bia];
    db.memberships = [join(feira, ana, day(20)), join(feira, bia, day(15))];

    const asAna = await findRecentCollaboratorsLean({ limit: 14, viewerUid: ana.uid });
    expect(asAna.map((r) => r.name)).toEqual(["Bia"]);

    const finds = db.membershipFinds;
    const asBia = await findRecentCollaboratorsLean({ limit: 14, viewerUid: bia.uid });
    expect(asBia.map((r) => r.name)).toEqual(["Ana"]);
    expect(db.membershipFinds).toBe(finds);
  });
});
