import { getFilters } from "@/server/controllers/filters.controller";

export async function GET(req: Request) {
  return getFilters(req);
}
