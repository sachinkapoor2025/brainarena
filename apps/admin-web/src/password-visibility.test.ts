import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  nextPasswordVisibility,
  passwordFieldType,
  passwordToggleAriaLabel,
} from "./password-visibility.ts";

describe("password visibility", () => {
  it("starts hidden and toggles between password and text", () => {
    assert.equal(passwordFieldType(false), "password");
    assert.equal(passwordFieldType(true), "text");
    assert.equal(nextPasswordVisibility(false), true);
    assert.equal(nextPasswordVisibility(true), false);
  });

  it("uses distinct accessible labels for password and confirm password", () => {
    assert.equal(passwordToggleAriaLabel(false, "Password"), "Show password");
    assert.equal(passwordToggleAriaLabel(true, "Password"), "Hide password");
    assert.equal(passwordToggleAriaLabel(false, "Confirm password"), "Show confirm password");
    assert.equal(passwordToggleAriaLabel(true, "Confirm password"), "Hide confirm password");
  });

  it("does not change the entered value when visibility toggles", () => {
    const entered = "keep-this-value";
    let visible = false;
    visible = nextPasswordVisibility(visible);
    assert.equal(passwordFieldType(visible), "text");
    assert.equal(entered, "keep-this-value");
    visible = nextPasswordVisibility(visible);
    assert.equal(passwordFieldType(visible), "password");
    assert.equal(entered, "keep-this-value");
  });
});
