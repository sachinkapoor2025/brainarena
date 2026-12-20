import { forwardAdminRequest } from "../../../../src/admin-proxy";

export const dynamic = "force-dynamic";

const identifier = /^[A-Za-z0-9_-]{1,80}$/;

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
    targetPath: `/admin/achievements${suffix}${incoming.search}`,
    unavailable: "The achievement service is unavailable.",
  });
}

function allowed(path: readonly string[], method: string): boolean {
  const [first, second] = path;
  if (path.length === 1 && first === "definitions") {
    return method === "GET";
  }
  if (
    path.length === 2 &&
    first === "definitions" &&
    second !== undefined &&
    identifier.test(second)
  ) {
    return method === "GET";
  }
  if (path.length === 1 && first === "awards") {
    return method === "GET";
  }
  return path.length === 1 && first === "mastery" && (method === "GET" || method === "POST");
}
