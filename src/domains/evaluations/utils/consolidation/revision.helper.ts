/**
 * Revisão pós-encerramento (Fase 5). Depois que o resultado é congelado (`lifecycle.rankFrozenAt`), o único jeito de a
 * nota de um projeto mudar é o organizador descartar/restaurar uma avaliação — isso não pode acontecer em silêncio:
 * o resultado passa a carregar `revisedAt`/`revision` (e o snapshot do encerramento, em `closing*`, mostra "era X").
 */

/** Tolerância para comparar percentuais (float): diferença menor que isso é a mesma nota. */
const GRADE_EPSILON = 1e-6;

export interface RevisionInput {
    /** O evento já foi congelado ao ler o evento deste recálculo. */
    frozen: boolean;
    /** Resultado gravado ANTES deste recálculo (`null` = nunca existiu). */
    previous: { finalPercentage?: number | null; computedAt?: Date | null; revision?: number | null } | null;
    /** Nota recém-calculada (percentual, `null` = sem nota). */
    nextPercentage: number | null;
    now: Date;
}

export interface RevisionPatch {
    revisedAt: Date;
    revision: number;
}

export const isSameGrade = (a: number | null | undefined, b: number | null | undefined): boolean => {
    const left = a ?? null;
    const right = b ?? null;
    if (left === null || right === null) return left === right;
    return Math.abs(left - right) < GRADE_EPSILON;
};

/**
 * `null` = nada a registrar. Só revisa quando: o evento está congelado, existe uma base de comparação REAL (resultado
 * já calculado — o placeholder criado por "marcar defasado" tem `computedAt` nulo e não conta) e a nota mudou.
 * `revision` é gravado como valor absoluto (`anterior + 1`), nunca `$inc`: dois recálculos simultâneos do mesmo
 * projeto produzem o mesmo número, em vez de contar a mesma mudança duas vezes.
 */
export const resolveRevision = ({ frozen, previous, nextPercentage, now }: RevisionInput): RevisionPatch | null => {
    if (!frozen || !previous || !previous.computedAt) return null;
    if (isSameGrade(previous.finalPercentage, nextPercentage)) return null;
    return { revisedAt: now, revision: (previous.revision ?? 0) + 1 };
};
