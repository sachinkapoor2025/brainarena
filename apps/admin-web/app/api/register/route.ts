import { registerAdmin } from "../../../src/admin-register";
import { mutationCsrfValid } from "../../../src/admin-csrf";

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
  const created = await registerAdmin({ request, body });
  if (!created.ok) {
    return Response.json(
      { ok: false, error: { code: created.code, message: created.message } },
      { status: created.status },
    );
  }
  return Response.json({ ok: true, data: created.data }, { status: 200 });
}
