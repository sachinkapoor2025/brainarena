import { forwardAdminRequest } from "../../../../src/admin-proxy";

export const dynamic = "force-dynamic";

const identifier = /^[A-Za-z0-9_-]{1,80}$/;
const sections = new Set(["devices", "awards", "reports", "appeals"]);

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
    targetPath: `/admin/players${suffix}${incoming.search}`,
    unavailable: "The player service is unavailable.",
  });
}

function allowed(path: readonly string[], method: string): boolean {
  if (method !== "GET") {
    return false;
  }
  if (path.length === 0) {
    return true;
  }
  const [playerId, section] = path;
  if (path.length === 1 && playerId !== undefined && identifier.test(playerId)) {
    return true;
  }
  return (
    path.length === 2 &&
    playerId !== undefined &&
    identifier.test(playerId) &&
    section !== undefined &&
    sections.has(section)
  );
}
