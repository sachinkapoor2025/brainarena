export const approvedAdminEmailDomains = ["occasionfun.co.uk", "mydgv.com"] as const;

export const officialCompanyEmailRequired = "Please use your official company email address.";

const approvedDomainSet = new Set<string>(approvedAdminEmailDomains);

export function adminEmailDomain(email: string): string | null {
  const trimmed = email.trim();
  const separator = trimmed.lastIndexOf("@");
  if (separator <= 0 || separator !== trimmed.indexOf("@") || separator === trimmed.length - 1) {
    return null;
  }
  const domain = trimmed.slice(separator + 1).toLowerCase();
  if (
    domain.length === 0 ||
    domain.includes("@") ||
    domain.startsWith(".") ||
    domain.endsWith(".")
  ) {
    return null;
  }
  return domain;
}

export function isApprovedAdminEmail(email: string): boolean {
  const domain = adminEmailDomain(email);
  return domain !== null && approvedDomainSet.has(domain);
}
