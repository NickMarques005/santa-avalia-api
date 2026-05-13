import { RequestResponseDto } from "../dtos/response/request.dto";

export const mapToRequestDto = (r: Record<string, any>): RequestResponseDto => ({
  id: r._id?.toString() ?? "",
  type: r.type,
  status: r.status,
  priority: r.priority,
  requester: r.requesterId && typeof r.requesterId === "object" && r.requesterId.name
    ? {
        id: r.requesterId._id?.toString() ?? r.requesterId.toString(),
        name: r.requesterId.name,
        email: r.requesterId.email,
        avatar: r.requesterId.avatar || undefined,
        currentRole: r.requesterId.role || undefined,
      }
    : { id: r.requesterId?.toString() ?? "", name: "", email: "" },
  title: r.title,
  message: r.message,
  requestedRole: r.requestedRole ?? undefined,
  expiresAt: r.expiresAt ?? undefined,
  reviewedAt: r.reviewedAt ?? undefined,
  reviewedBy: r.reviewedById
    ? { id: r.reviewedById?.toString(), name: "" }
    : undefined,
  rejectionReason: r.rejectionReason ?? undefined,
  createdAt: r.createdAt,
  updatedAt: r.updatedAt,
});
