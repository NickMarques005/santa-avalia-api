/**
 * Status de sessão é FUNÇÃO PURA do tempo (plano D2, 2.D): nunca é gravado nem ganha job de transição —
 * deriva de `startsAt/endsAt` × agora, no momento da leitura. Mesmas fronteiras do filtro `status` da
 * listagem (`eventSession.repository.ts`) e de `getSessionStatus.helper.ts` no front.
 */
export type DerivedEventSessionStatus = "upcoming" | "ongoing" | "ended";

type DateLike = Date | string | number;

const time = (value: DateLike) => (value instanceof Date ? value : new Date(value)).getTime();

export const getEventSessionStatus = (
  startsAt: DateLike,
  endsAt: DateLike,
  now: DateLike = new Date(),
): DerivedEventSessionStatus => {
  const t = time(now);
  if (time(startsAt) > t) return "upcoming";
  if (time(endsAt) < t) return "ended";
  return "ongoing";
};
