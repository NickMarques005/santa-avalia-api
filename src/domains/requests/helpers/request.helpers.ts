import { RequestResponseDto } from "../dtos/response/request.dto";

export const mapToRequestDto = (r: Record<string, any>): RequestResponseDto => {
  const isExpired =
    r.status === "pending" &&
    r.expiresAt != null &&
    new Date(r.expiresAt) < new Date();

  const requester =
    r.requesterId && typeof r.requesterId === "object" && r.requesterId.name
      ? {
          id: r.requesterId._id?.toString() ?? r.requesterId.toString(),
          name: r.requesterId.name,
          email: r.requesterId.email,
          avatar: r.requesterId.avatar || undefined,
          currentRole: r.requesterId.role || undefined,
        }
      : { id: r.requesterId?.toString() ?? "", name: "", email: "" };

  const reviewedBy =
    r.reviewedById && typeof r.reviewedById === "object" && r.reviewedById.name
      ? {
          id: r.reviewedById._id?.toString() ?? r.reviewedById.toString(),
          name: r.reviewedById.name,
          avatar: r.reviewedById.avatar || undefined,
          role: r.reviewedById.role,
        }
      : undefined;

  return {
    id: r._id?.toString() ?? "",
    type: r.type,
    status: r.status,
    priority: r.priority,
    isExpired,
    requester,
    title: r.title,
    message: r.message,
    requestedRole: r.requestedRole ?? undefined,
    eventId: r.eventId ?? undefined,
    eventTitle: r.eventTitle ?? undefined,
    projectId: r.projectId ?? undefined,
    projectTitle: r.projectTitle ?? undefined,
    formId: r.formId ?? undefined,
    formTitle: r.formTitle ?? undefined,
    expiresAt: r.expiresAt ?? undefined,
    reviewedAt: r.reviewedAt ?? undefined,
    reviewedBy,
    rejectionReason: r.rejectionReason ?? undefined,
    createdAt: r.createdAt,
    updatedAt: r.updatedAt,
  };
};
