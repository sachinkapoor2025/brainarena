import { jsonWithCookies, signOutAdmin } from "../../../../src/admin-auth";
import { csrfRejected } from "../../../../src/admin-csrf";

export const dynamic = "force-dynamic";

export async function POST(request: Request): Promise<Response> {
  if (csrfRejected(request)) {
    return Response.json(
      { ok: false, error: { code: "forbidden", message: "The request is not valid." } },
      { status: 403 },
    );
  }
  const signedOut = await signOutAdmin({ request });
  if (signedOut.hadSession && !signedOut.upstreamRevoked) {
    return jsonWithCookies(
      {
        ok: false,
        error: {
          code: "sign_out_incomplete",
          message: "Signed out in this browser. The access token could not be revoked.",
        },
        data: { signedIn: false, upstreamRevoked: false },
      },
      503,
      signedOut.cookies,
    );
  }
  return jsonWithCookies(
    { ok: true, data: { signedIn: false, upstreamRevoked: signedOut.upstreamRevoked } },
    200,
    signedOut.cookies,
  );
}
