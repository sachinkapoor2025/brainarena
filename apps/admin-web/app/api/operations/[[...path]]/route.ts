import { forwardAdminRequest } from "../../../../src/admin-proxy";

export const dynamic = "force-dynamic";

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
  if (path.length !== 0) {
    return Response.json(
      { ok: false, error: { code: "not_found", message: "This route is not implemented." } },
      { status: 404 },
    );
  }
  const incoming = new URL(request.url);
  return forwardAdminRequest({
    request,
    method,
    targetPath: `/admin/operations${incoming.search}`,
    unavailable: "The operations service is unavailable.",
  });
}
