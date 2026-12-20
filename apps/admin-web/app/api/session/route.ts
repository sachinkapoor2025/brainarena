import { jsonWithCookies, readAdminSession, signInAdmin } from "../../../src/admin-auth";
import { mutationCsrfValid } from "../../../src/admin-csrf";

export const dynamic = "force-dynamic";

export async function GET(request: Request): Promise<Response> {
  const session = await readAdminSession({ request });
  if (!session.signedIn && session.unavailable) {
    return jsonWithCookies(
      {
        ok: false,
        error: { code: "policy_unconfigured", message: "Authentication is unavailable." },
        data: { signedIn: false, unavailable: true, csrfToken: session.csrfToken },
      },
      503,
      session.cookies,
    );
  }
  return jsonWithCookies(
    session.signedIn
      ? {
          ok: true,
          data: {
            signedIn: true,
            role: session.role,
            name: session.name,
            createdAt: session.createdAt,
            csrfToken: session.csrfToken,
          },
        }
      : {
          ok: true,
          data: { signedIn: false, expired: session.expired, csrfToken: session.csrfToken },
        },
    200,
    session.cookies,
  );
}

export async function POST(request: Request): Promise<Response> {
  if (!mutationCsrfValid(request)) {
    return Response.json(
      { ok: false, error: { code: "forbidden", message: "The request is not valid." } },
      { status: 403, headers: { "cache-control": "no-store" } },
    );
  }
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return Response.json(
      { ok: false, error: { code: "validation_error", message: "The request is not valid." } },
      { status: 400, headers: { "cache-control": "no-store" } },
    );
  }
  const signed = await signInAdmin({ request, body });
  if (!signed.ok) {
    return Response.json(
      { ok: false, error: { code: signed.code, message: signed.message } },
      { status: signed.status, headers: { "cache-control": "no-store" } },
    );
  }
  return jsonWithCookies({ ok: true, data: signed.data }, 200, signed.cookies);
}
