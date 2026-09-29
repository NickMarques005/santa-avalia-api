// Barril de re-export — o domínio foi dividido por feature em
// eventCore/eventLifecycle/eventMembers/eventListing/eventAvailable/
// eventView/eventFeatured/eventCalendar (ver cada arquivo para a
// implementação real). Este arquivo existe só para preservar o contrato
// externo já usado por outros domínios (`import * as eventRepo from
// "@domains/events/repositories/event.repository"` em
// event-invitations/services/eventInvitation.service.ts,
// requests/services/adminRequest.service.ts e
// requests/services/userRequest.service.ts) sem forçá-los a saber da divisão
// interna. Novo código dentro do domínio events deve importar direto do
// arquivo de feature, não deste barril.
export * from "./eventCore.repository";
export * from "./eventLifecycle.repository";
export * from "./eventMembers.repository";
export * from "./eventListing.repository";
export * from "./eventAvailable.repository";
export * from "./eventFeatured.repository";
export * from "./eventCalendar.repository";
