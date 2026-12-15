/**
 * Escrita por folha dos campos do form que ficam fora do Y.Doc (header, tema, pontuação, configurações), no PATCH do
 * form e no do rascunho da revisão. O cliente manda só as folhas que mudou e cada uma vira um `$set` próprio: duas
 * pessoas editando campos diferentes nunca desfazem uma à outra.
 */

export const isPlainObject = (value: unknown): value is Record<string, unknown> =>
  !!value && typeof value === "object" && !Array.isArray(value);

/** Caminhos das folhas de `value` até `depth` níveis (objetos mais fundos contam como folha). */
export const leafPaths = (value: Record<string, unknown>, depth: number, prefix: string[] = []): string[][] =>
  Object.entries(value).flatMap(([key, child]) =>
    depth > 1 && isPlainObject(child) ? leafPaths(child, depth - 1, [...prefix, key]) : [[...prefix, key]],
  );

export const valueAt = (value: unknown, path: string[]) =>
  path.reduce<unknown>((node, key) => (isPlainObject(node) ? node[key] : undefined), value);

/** Um `$set` por folha de `patch` sob `prefix`. Sem objeto no documento ainda, grava o objeto inteiro. */
export const leafSets = (
  prefix: string,
  patch: Record<string, unknown>,
  depth: number,
  current: unknown,
): Record<string, unknown> => {
  if (!isPlainObject(current)) return { [prefix]: patch };
  return Object.fromEntries(leafPaths(patch, depth).map((path) => [`${prefix}.${path.join(".")}`, valueAt(patch, path)]));
};

/**
 * Para valores normalizados no servidor (configurações): um `$set` por folha de `next` diferente da atual — cobre o
 * que o cliente mandou e o que a normalização derivou disso (ex.: a nota média acompanha a nota máxima).
 */
export const changedLeafSets = (
  prefix: string,
  next: Record<string, unknown>,
  depth: number,
  current: unknown,
): Record<string, unknown> => {
  if (!isPlainObject(current)) return { [prefix]: next };
  const same = (a: unknown, b: unknown) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
  return Object.fromEntries(
    leafPaths(next, depth)
      .filter((path) => !same(valueAt(next, path), valueAt(current, path)))
      .map((path) => [`${prefix}.${path.join(".")}`, valueAt(next, path)]),
  );
};
