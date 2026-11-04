// Tipos verdadeiramente cross-cutting entre os dtos de evento — evita import
// cruzado entre arquivos de dto irmãos (eventListing, eventFeatured, etc.).

export type AvailableEventStatus = "upcoming" | "in_progress" | "closed" | "completed";

export interface EventMemberAvatarResponse {
  id: string;
  name: string;
  avatar?: string | null;
}
