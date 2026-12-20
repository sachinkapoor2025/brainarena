import { forwardAdminRequest } from "../../../../src/admin-proxy";

export const dynamic = "force-dynamic";

const identifier = /^[A-Za-z0-9_-]{1,80}$/;
const zones = new Set(["mystery", "funny", "idea-lab", "puzzle", "what-if"]);

type Context = { params: Promise<{ path?: string[] }> };

export function GET(request: Request, context: Context) {
  return forward(request, context, "GET");
}

export function POST(request: Request, context: Context) {
  return forward(request, context, "POST");
}

async function forward(request: Request, context: Context, method: string): Promise<Response> {
  const params = await context.params;
  const path = params.path ?? [];
  if (!allowed(path, method)) {
    return Response.json(
      { ok: false, error: { code: "not_found", message: "This route is not implemented." } },
      { status: 404 },
    );
  }
  const incoming = new URL(request.url);
  const suffix = path.length === 0 ? "" : `/${path.join("/")}`;
  return forwardAdminRequest({
    request,
    method,
    targetPath: `/admin/games${suffix}${incoming.search}`,
    unavailable: "The game service is unavailable.",
  });
}

function allowed(path: readonly string[], method: string): boolean {
  const [first, second] = path;
  if (path.length === 1 && first === "zones") {
    return method === "GET";
  }
  if (path.length === 2 && first === "zones" && second !== undefined && zones.has(second)) {
    return method === "GET";
  }
  if (path.length === 1 && first === "challenges") {
    return method === "GET";
  }
  if (
    path.length === 2 &&
    first === "challenges" &&
    second !== undefined &&
    identifier.test(second)
  ) {
    return method === "GET";
  }
  if (path.length === 1 && (first === "daily" || first === "seasons")) {
    return method === "GET" || method === "POST";
  }
  return path.length === 1 && first === "ledger" && method === "GET";
}
