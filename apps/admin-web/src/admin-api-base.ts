export function adminApiBase(
  configured: string | undefined = process.env.NEXT_PUBLIC_API_BASE_URL,
): string {
  if (configured === undefined || configured.trim().length === 0) {
    return "http://127.0.0.1:4000";
  }
  return configured.replace(/\/$/, "");
}
