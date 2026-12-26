import type { TaskConfig } from "payload";
import { runDiscovery } from "../opportunities/discovery/pipeline";

export const DISCOVERY_QUEUE = "discovery";

/** Own queue: slow provider calls must not hold up notifications or other jobs. */
export const discoverOpportunitiesTask: TaskConfig = {
  slug: "discoverOpportunities",
  schedule: [{ cron: "10 * * * *", queue: DISCOVERY_QUEUE }],
  retries: 1,
  handler: async ({ req }) => {
    const report = await runDiscovery(req.payload);
    if (report?.errors.length) {
      req.payload.logger.warn(
        { errors: report.errors.slice(0, 10) },
        "Opportunity discovery finished with errors"
      );
    }
    return { output: {} };
  },
};
