import { getFilters } from "@/server/controllers/filters.controller";
import { withApiLogging } from "@/server/logging/api-logging";

export const GET = withApiLogging(getFilters);
