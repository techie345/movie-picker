import { pick } from "@/server/controllers/pick.controller";

export async function POST(req: Request) {
  return pick(req);
}
