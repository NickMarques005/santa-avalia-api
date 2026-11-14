import { z } from "zod";
import { DASHBOARD_PERIODS } from "../../helpers/adminDashboard.helpers";

export const DashboardPeriodQuerySchema = z.object({
  period: z.enum(DASHBOARD_PERIODS).default("last7days"),
});
