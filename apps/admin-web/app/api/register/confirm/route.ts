import { confirmAdminRegistration } from "../../../../src/admin-register";
import { mutationCsrfValid } from "../../../../src/admin-csrf";

export const dynamic = "force-dynamic";

export async function POST(request: Request): Promise<Response> {
  if (!mutationCsrfValid(request)) {
    return Response.json(
      { ok: false, error: { code: "forbidden", message: "The request is not valid." } },
      { status: 403 },
    );
  }
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return Response.json(
      { ok: false, error: { code: "validation_error", message: "The request is not valid." } },
      { status: 400 },
    );
  }
  const confirmed = await confirmAdminRegistration({ request, body });
  if (!confirmed.ok) {
    return Response.json(
      { ok: false, error: { code: confirmed.code, message: confirmed.message } },
      { status: confirmed.status },
    );
  }
  return Response.json({ ok: true, data: confirmed.data }, { status: 200 });
}
