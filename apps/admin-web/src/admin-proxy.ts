import { adminApiBase } from "./admin-api-base.ts";
import { csrfRejected } from "./admin-csrf.ts";
import { adminProxyAuthorizationFromRequest } from "./admin-proxy-auth.ts";

export async function forwardAdminRequest(input: {
  readonly request: Request;
  readonly method: string;
  readonly targetPath: string;
  readonly unavailable: string;
}): Promise<Response> {
  if (csrfRejected(input.request)) {
    return Response.json(
      { ok: false, error: { code: "forbidden", message: "The request is not valid." } },
      { status: 403 },
    );
  }
  const headers = new Headers();
  const authorization = adminProxyAuthorizationFromRequest(input.request);
  if (authorization !== null) {
    headers.set("authorization", authorization);
  }
  if (input.method !== "GET") {
    headers.set("content-type", "application/json");
  }
  try {
    const response = await fetch(`${adminApiBase()}${input.targetPath}`, {
      method: input.method,
      headers,
      body: input.method === "GET" ? undefined : await input.request.text(),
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
        error: { code: "policy_unconfigured", message: input.unavailable },
      },
      { status: 503 },
    );
  }
}
