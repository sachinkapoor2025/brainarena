import { adminProxyAuthorization } from "../../../../src/admin-proxy-auth";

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
  const target = `${apiBase()}/admin/content${suffix}${incoming.search}`;
  const headers = new Headers();
  const authorization = authorizationFor(request);
  if (authorization !== null) {
    headers.set("authorization", authorization);
  }
  if (method !== "GET") {
    headers.set("content-type", "application/json");
  }
  try {
    const response = await fetch(target, {
      method,
      headers,
      body: method === "GET" ? undefined : await request.text(),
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
        error: { code: "policy_unconfigured", message: "The content service is unavailable." },
      },
      { status: 503 },
    );
  }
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
