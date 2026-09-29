/**
 * Constantes da coalescência de sessões de edição contínua (RDN
 * "Coalescência de Atividades de Edição Contínua"). Centralizadas aqui
 * para não espalhar números mágicos pelos call sites de recordEventActivity.
 */

/** Janela deslizante: tempo sem novo bump até uma sessão ser considerada encerrada. */
export const ACTIVITY_SESSION_WINDOW_MINUTES = 12;

/** Teto de duração máxima de uma sessão, mesmo com edição 100% contínua. */
export const ACTIVITY_SESSION_MAX_MINUTES = 90;

export const ACTIVITY_SESSION_WINDOW_MS = ACTIVITY_SESSION_WINDOW_MINUTES * 60_000;
export const ACTIVITY_SESSION_MAX_MS = ACTIVITY_SESSION_MAX_MINUTES * 60_000;
