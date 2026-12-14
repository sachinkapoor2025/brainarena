import { adminProxyAuthorization } from "../../../../src/admin-proxy-auth";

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
  const target = `${apiBase()}/admin/players${suffix}${incoming.search}`;
  const headers = new Headers();
  const authorization = authorizationFor(request);
  if (authorization !== null) {
    headers.set("authorization", authorization);
  }
  try {
    const response = await fetch(target, {
      method,
      headers,
      cache: "no-store",
    });
    return new Response(await response.text(), {
      status: response.status,
      headers: { "content-type": response.headers.get("content-type") ?? "application/json" },
    });
  } catch {
    return Response.json(
      {
        ok: false,
        error: { code: "policy_unconfigured", message: "The player service is unavailable." },
      },
      { status: 503 },
    );
  }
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

function authorizationFor(request: Request): string | null {
  return adminProxyAuthorization({
    incoming: request.headers.get("authorization"),
    environment: process.env.NEXT_PUBLIC_BRAINARENA_ENVIRONMENT,
    developmentToken: process.env.BRAINARENA_ADMIN_ACCESS_TOKEN,
  });
}

function apiBase(): string {
  const configured = process.env.NEXT_PUBLIC_API_BASE_URL;
  if (configured === undefined || configured.trim().length === 0) {
    return "http://127.0.0.1:4000";
  }
  return configured.replace(/\/$/, "");
}
