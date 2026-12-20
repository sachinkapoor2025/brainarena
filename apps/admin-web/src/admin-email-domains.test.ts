import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  adminEmailDomain,
  approvedAdminEmailDomains,
  isApprovedAdminEmail,
  officialCompanyEmailRequired,
} from "./admin-email-domains.ts";

describe("admin email domains", () => {
  it("keeps the approved company domains in one list", () => {
    assert.deepEqual([...approvedAdminEmailDomains], ["occasionfun.co.uk", "mydgv.com"]);
    assert.equal(officialCompanyEmailRequired, "Please use your official company email address.");
  });

  it("accepts both approved domains case-insensitively", () => {
    assert.equal(isApprovedAdminEmail("alex@occasionfun.co.uk"), true);
    assert.equal(isApprovedAdminEmail("alex@mydgv.com"), true);
    assert.equal(isApprovedAdminEmail("Alex@OccasionFun.co.uk"), true);
    assert.equal(isApprovedAdminEmail("Alex@MyDGV.COM"), true);
    assert.equal(adminEmailDomain("  Alex@MyDGV.COM  "), "mydgv.com");
  });

  it("rejects Gmail, Yahoo, lookalikes, and subdomains", () => {
    assert.equal(isApprovedAdminEmail("alex@gmail.com"), false);
    assert.equal(isApprovedAdminEmail("alex@yahoo.com"), false);
    assert.equal(isApprovedAdminEmail("alex@occasionfun.co.uk.attacker.com"), false);
    assert.equal(isApprovedAdminEmail("alex@mydgv.com.example.com"), false);
    assert.equal(isApprovedAdminEmail("alex@mail.mydgv.com"), false);
    assert.equal(isApprovedAdminEmail("alex@hr.occasionfun.co.uk"), false);
  });

  it("rejects invalid email addresses", () => {
    assert.equal(adminEmailDomain("not-an-email"), null);
    assert.equal(adminEmailDomain("alex@"), null);
    assert.equal(adminEmailDomain("@mydgv.com"), null);
    assert.equal(isApprovedAdminEmail("alex@mydgv"), false);
  });
});
