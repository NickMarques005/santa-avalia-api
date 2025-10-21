
// -----------------------------
// Tipos básicos legíveis
// -----------------------------
export type DateString = string; // formato esperado: "YYYY-MM-DD" (validar em runtime)
export type TimeHHMM = string; // formato esperado: "HH:mm" (validar em runtime)
export type Timezone = string; // IANA timezone, ex: "America/Sao_Paulo"

// -----------------------------
// Metadados de um slot (informações úteis sem envolver inscrições)
// -----------------------------
export interface SlotMeta {
  id?: string; // id local do meta (opcional)
  title?: string; // ex: "Sessão de Avaliação A"
  description?: string; // descrição curta
  locationId?: string | null; // referência a local
  locationName?: string | null; // nome legível da sala/ambiente
  isVirtual?: boolean; // sessão remota
  extra?: Record<string, any>; // campo para extensões
}

// -----------------------------
// Recorrência suportada
// -----------------------------
export type Recurrence = "single" | "daily" | "weekly";

// -----------------------------
// Base para todos os slots
// -----------------------------
export interface BaseSlot {
  id: string; // identificador único do slot dentro do evento
  recurrence: Recurrence; // tipo de recorrência
  // horários em formato "HH:mm"
  startTime: TimeHHMM;
  endTime: TimeHHMM;
  // zona horária opcional por slot — em geral preferir timezone no EventPeriod
  // se não fornecido, usa EventPeriod.timezone
  timezone?: Timezone;
  // Limita a aplicação da regra do slot dentro do EventPeriod
  // (útil quando um slot só vale para parte do período do evento)
  effectiveStartDate?: DateString; // inclusive
  effectiveEndDate?: DateString; // inclusive
  // para recurrences: intervalo entre repetições (ex: a cada 2 semanas)
  interval?: number; // default 1
  // dias da semana aplicáveis. 0 = Domingo, 1 = Segunda ... 6 = Sábado
  weekdays?: number[];
  // exceções e inclusões específicas (datas YYYY-MM-DD)
  excludedDates?: DateString[]; // datas que serão puladas
  includedDates?: DateString[]; // datas adicionais fora da regra
  // metadados descritivos
  meta?: SlotMeta;
}

// -----------------------------
// Tipos específicos para cada recorrência
// -----------------------------
export interface SingleSlot extends BaseSlot {
  recurrence: "single";
  date: DateString; // data única em que este slot ocorre
}

export interface DailySlot extends BaseSlot {
  recurrence: "daily";
  // interval: a cada N dias (opcional, default 1)
  // weekdays: opcional — se informado, repete apenas nesses dias da semana
}

export interface WeeklySlot extends BaseSlot {
  recurrence: "weekly";
  // weekdays: obrigatório para weekly
  weekdays: number[];
}

export type EventPeriodSlot = SingleSlot | DailySlot | WeeklySlot;

// -----------------------------
// Período principal do evento
// -----------------------------
export interface EventPeriod {
  id?: string; // id para referência dentro do event
  // limites do período (datas ISO YYYY-MM-DD). startDate sempre existe.
  startDate?: DateString | null;
  endDate?: DateString | null; // se null/ausente => período aberto (ou single-day)
  // timezone preferencial do período (IANA). Importante para cálculos/visualização.
  timezone?: Timezone;
  // slots que pertencem a este período
  slots: EventPeriodSlot[];
  // exceções aplicadas ao período todo (ex: feriados gerais)
  excludedDates?: DateString[];
  // metadados do periodo (ex: nome de bloco, local padrão, nota)
  meta?: {
    name?: string;
    description?: string;
    defaultLocationId?: string | null;
    extra?: Record<string, any>;
  };
}

// -----------------------------
// Ocorrência gerada (opcional — modelo para o backend armazenar ocorrências expandidas)
// -----------------------------

export interface Occurrence {
  id: string; // uuid da ocorrência
  eventId?: string; // referência ao evento
  slotId?: string | null; // referencia ao slot que originou (se houver)
  startsAt: string; // ex: 2025-09-01T20:00:00Z
  endsAt: string; // ex: 2025-09-01T22:00:00Z
  // timezone redundante para facilitar display
  timezone?: Timezone;
  // status da ocorrência
  status?: "scheduled" | "cancelled" | "modified" | "superseded";
  // dados livres do slot no momento de geração
  meta?: SlotMeta | null;
}
