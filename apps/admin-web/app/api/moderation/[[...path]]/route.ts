import { forwardAdminRequest } from "../../../../src/admin-proxy";

export const dynamic = "force-dynamic";

const identifier = /^[A-Za-z0-9_-]{1,80}$/;
const actions = new Set(["review", "act", "dismiss"]);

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
    targetPath: `/admin/reports${suffix}${incoming.search}`,
    unavailable: "The moderation service is unavailable.",
  });
}

function allowed(path: readonly string[], method: string): boolean {
  if (path.length === 0) {
    return method === "GET";
  }
  const [reportId, action] = path;
  if (reportId === undefined || !identifier.test(reportId)) {
    return false;
  }
  if (path.length === 1) {
    return method === "GET";
  }
  return path.length === 2 && method === "POST" && action !== undefined && actions.has(action);
}
