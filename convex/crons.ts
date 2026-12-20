import { cronJobs } from "convex/server";
import { internal } from "./_generated/api";

const crons = cronJobs();

crons.interval("cleanup expired rate limits", { hours: 1 }, internal.rateLimiting.cleanupExpiredRateLimits);
crons.interval("delete old error reports", { hours: 24 }, internal.errorReports.deleteOld);
crons.interval("cleanup expired AI cache", { hours: 1 }, internal.aiCache.cleanupExpiredCache);
crons.interval("scan expiring allocations", { hours: 24 }, internal.alerts.scanExpiringAllocations, {});
crons.interval("reconcile warehouse capacity", { hours: 24 }, internal.warehouses.reconcileWarehouseCapacity, {});

crons.interval("cleanup expired auth sessions and tokens", { hours: 6 }, internal.authInternal.cleanupAuthRecords);

export default crons;
