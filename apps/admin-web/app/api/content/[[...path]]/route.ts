import { forwardAdminRequest } from "../../../../src/admin-proxy";

export const dynamic = "force-dynamic";

const identifier = /^[A-Za-z0-9_-]{1,80}$/;
const actions = new Set(["versions", "submit", "approve", "reject", "publish", "assets"]);

type Context = { params: Promise<{ path?: string[] }> };

export function GET(request: Request, context: Context) {
  return forward(request, context, "GET");
}

export function POST(request: Request, context: Context) {
  return forward(request, context, "POST");
}

export function PATCH(request: Request, context: Context) {
  return forward(request, context, "PATCH");
}

async function forward(request: Request, context: Context, method: string): Promise<Response> {
  const params = await context.params;
  const path = params.path ?? [];
  if (!allowed(path)) {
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
    targetPath: `/admin/content${suffix}${incoming.search}`,
    unavailable: "The content service is unavailable.",
  });
}

function allowed(path: readonly string[]): boolean {
  const [id, action] = path;
  if (path.length === 0) {
    return true;
  }
  if (id === undefined || !identifier.test(id)) {
    return false;
  }
  if (path.length === 1) {
    return true;
  }
  return path.length === 2 && action !== undefined && actions.has(action);
}
