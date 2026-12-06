import { pick } from "@/server/controllers/pick.controller";
import { withApiLogging } from "@/server/logging/api-logging";

export const POST = withApiLogging(pick);
