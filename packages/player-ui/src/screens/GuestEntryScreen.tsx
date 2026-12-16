import { colors, layout, radius, spacing } from "@brainarena/ui-tokens";
import type { NavigationPattern } from "@brainarena/ui-tokens";
import type { ReactNode } from "react";
import { useState } from "react";
import type { PlayerAuthClient } from "../auth/player-auth-client";
import type { PushRegistrationSource } from "../notifications/push-registration";
import { settlePushRegistration } from "../notifications/push-registration";
import { Pressable, View } from "react-native";
import { Button } from "../components/Button";
import { Quirk } from "../components/Quirk";
import { TextField } from "../components/TextField";
import { TypeText } from "../components/TypeText";
import { focusRing } from "../styles";
import { useFocusState } from "../use-focus-state";
import {
  deriveAgeCategory,
  guestMergeSentence,
  guestPreviewDestination,
  issueFor,
  previewNotices,
  profileAgeCategory,
  registerResult,
  resetResult,
  signInResult,
  validateConnectedProfile,
  validateRegistration,
  validateResetEmail,
  validateSignIn,
  validateVerificationCode,
  verifyResult,
} from "./entry-validation";
import type { FieldIssue } from "./entry-validation";
import { phoneEntryTab, playerJourney, resolveEnterPanel } from "./journey";
import type { EnterPanel } from "./journey";
import { PreviewNotice } from "./PreviewNotice";
import { entryArrangement } from "./screen-layout";
import { SegmentTabs } from "./SegmentTabs";

const phoneTabs = [
  { id: "entry", label: "Entry" },
  { id: "register", label: "Register" },
  { id: "verify", label: "Verify" },
  { id: "errors", label: "Errors" },
] as const;

export function GuestEntryScreen({
  pattern,
  panel,
  onNavigate,
  auth,
  pushRegistration,
}: {
  pattern: NavigationPattern;
  panel: string | null;
  onNavigate: (path: string) => void;
  auth?: PlayerAuthClient;
  pushRegistration?: PushRegistrationSource;
}) {
  const arrangement = entryArrangement(pattern);
  const selected = resolveEnterPanel(panel);
  const [signInEmail, setSignInEmail] = useState("");
  const [signInPassword, setSignInPassword] = useState("");
  const [displayName, setDisplayName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [birthYear, setBirthYear] = useState("");
  const [country, setCountry] = useState("");
  const [termsAccepted, setTermsAccepted] = useState(false);
  const [code, setCode] = useState("");
  const [resetEmail, setResetEmail] = useState("");
  const [recoveryCode, setRecoveryCode] = useState("");
  const [recoveryPassword, setRecoveryPassword] = useState("");
  const [pending, setPending] = useState<string | null>(null);
  const [sessionHeld, setSessionHeld] = useState(
    auth?.accessToken() !== null && auth !== undefined,
  );
  const [signInTone, setSignInTone] = useState<NoticeTone>("preview");
  const [registerNotice, setRegisterNotice] = useState<string | null>(null);
  const [registerTone, setRegisterTone] = useState<NoticeTone>("preview");
  const [verifyTone, setVerifyTone] = useState<NoticeTone>("preview");
  const [resetTone, setResetTone] = useState<NoticeTone>("preview");
  const [guestNotice, setGuestNotice] = useState<string | null>(null);
  const [guestTone, setGuestTone] = useState<NoticeTone>("preview");
  const [signInIssues, setSignInIssues] = useState<FieldIssue[]>([]);
  const [registerIssues, setRegisterIssues] = useState<FieldIssue[]>([]);
  const [verifyIssues, setVerifyIssues] = useState<FieldIssue[]>([]);
  const [resetIssues, setResetIssues] = useState<FieldIssue[]>([]);
  const [signInNotice, setSignInNotice] = useState<string | null>(null);
  const [verifyNotice, setVerifyNotice] = useState<string | null>(null);
  const [resetNotice, setResetNotice] = useState<string | null>(null);
  const year = Number(birthYear.trim());
  const ageCategory = /^\d{4}$/.test(birthYear.trim()) ? deriveAgeCategory(year, new Date()) : null;
  const show = (name: "guest" | "sign-in" | "register" | "verify" | "forgot" | "errors") => {
    if (arrangement !== "tabs") {
      return true;
    }
    const tab = phoneEntryTab(selected);
    if (name === "guest" || name === "sign-in") {
      return tab === "entry";
    }
    return tab === name;
  };
  async function submitSignIn(): Promise<void> {
    const issues = validateSignIn({ email: signInEmail, password: signInPassword });
    setSignInIssues(issues);
    if (auth === undefined) {
      const result = signInResult(issues);
      setSignInTone("preview");
      setSignInNotice(result.kind === "preview" ? result.notice : null);
      return;
    }
    if (issues.length > 0) {
      setSignInNotice(null);
      return;
    }
    setPending("sign-in");
    const result = await auth.signIn({ email: signInEmail.trim(), password: signInPassword });
    setSignInPassword("");
    if (result.ok) {
      setSessionHeld(true);
      await ensureAccount();
      return;
    }
    setPending(null);
    setSessionHeld(false);
    setSignInTone("error");
    setSignInNotice(result.message);
    if (result.code === "verification_required") {
      onNavigate(playerJourney.verification);
    }
  }
  async function submitSignOut(): Promise<void> {
    if (auth === undefined) {
      return;
    }
    setPending("sign-out");
    const result = await auth.signOut();
    setPending(null);
    setSessionHeld(false);
    setSignInPassword("");
    setSignInTone(result.ok ? "success" : "error");
    setSignInNotice(
      result.ok
        ? "Signed out. The access token was cleared from this app session."
        : "The access token was cleared from this app session. The server could not confirm sign-out.",
    );
  }
  async function submitGuest(): Promise<void> {
    if (auth === undefined) {
      onNavigate(guestPreviewDestination().path);
      return;
    }
    setPending("guest");
    const created = await auth.ensureGuest();
    setPending(null);
    if (!created.ok) {
      setGuestTone("error");
      setGuestNotice(created.message);
      return;
    }
    setGuestTone("success");
    setGuestNotice("Guest session ready. This browser will reuse the server-issued session.");
    onNavigate("/home");
  }
  async function ensureAccount(): Promise<void> {
    if (auth === undefined) {
      setPending(null);
      return;
    }
    try {
      await saveProfile();
    } finally {
      setPending(null);
    }
  }
  async function saveProfile(): Promise<void> {
    if (auth === undefined) {
      return;
    }
    const existing = await auth.readProfile();
    if (existing.ok) {
      await finishTransfer("Profile already exists.");
      return;
    }
    if (existing.code !== "not_found") {
      setRegisterTone("error");
      setSignInTone("error");
      setRegisterNotice(existing.message);
      setSignInNotice(existing.message);
      return;
    }
    const today = new Date();
    const issues = validateConnectedProfile({ displayName, birthYear, country }, today);
    const category = profileAgeCategory(birthYear, today);
    if (issues.length > 0 || category === null) {
      setRegisterIssues(issues);
      const message =
        "Add a display name, birth year, and two-letter country code, then save the profile.";
      setRegisterTone("error");
      setSignInTone("error");
      setRegisterNotice(message);
      setSignInNotice(message);
      onNavigate(playerJourney.registration);
      return;
    }
    setPending("profile");
    const created = await auth.createProfile({
      displayName: displayName.trim(),
      ageCategory: category,
      countryCode: country.trim().toUpperCase(),
      guestSessionId: auth.guestSessionId(),
    });
    setPending(null);
    if (!created.ok) {
      setRegisterTone("error");
      setSignInTone("error");
      setRegisterNotice(created.message);
      setSignInNotice(created.message);
      return;
    }
    await finishTransfer("Profile saved.");
  }
  async function finishTransfer(prefix: string): Promise<void> {
    let message = prefix;
    let tone: NoticeTone = "success";
    let moved = false;
    if (auth !== undefined && auth.guestCredential() !== null) {
      setPending("transfer");
      const merged = await auth.mergeGuest();
      setPending(null);
      message = merged.ok
        ? `${prefix} ${guestMergeSentence(merged.data)}`
        : `${prefix} ${merged.message}`;
      tone = merged.ok ? "success" : "error";
      moved = true;
    }
    const push = await describePush();
    if (push !== null) {
      message = `${message} ${push.message}`;
      if (push.status === "failed") {
        tone = "error";
      }
    }
    setRegisterTone(tone);
    setSignInTone(tone);
    setRegisterNotice(message);
    setSignInNotice(message);
    if (moved) {
      onNavigate(playerJourney.transfer);
    }
  }
  async function describePush(): Promise<{
    readonly status: string;
    readonly message: string;
  } | null> {
    if (auth === undefined || pushRegistration === undefined) {
      return null;
    }
    const settled = await settlePushRegistration({
      authenticated: auth.accessToken() !== null,
      source: pushRegistration,
      register: (body) => auth.registerPushDevice(body),
    });
    if (settled.status === "registered") {
      return { status: settled.status, message: "This device is registered for notifications." };
    }
    if (settled.status === "denied") {
      return {
        status: settled.status,
        message: "Notification permission was denied, so this device was not registered.",
      };
    }
    if (settled.status === "unsupported") {
      return { status: settled.status, message: "This device cannot register for notifications." };
    }
    if (settled.status === "failed") {
      return {
        status: settled.status,
        message: `${settled.message} Save the profile again to retry.`,
      };
    }
    return { status: settled.status, message: "This device was not registered for notifications." };
  }
  async function submitRegistration(): Promise<void> {
    const today = new Date();
    if (auth !== undefined && sessionHeld) {
      const issues = validateConnectedProfile({ displayName, birthYear, country }, today);
      setRegisterIssues(issues);
      if (issues.length > 0) {
        setRegisterNotice(null);
        return;
      }
      await ensureAccount();
      return;
    }
    const issues = combineIssues(
      auth === undefined
        ? []
        : validateConnectedProfile({ displayName, birthYear, country }, today),
      validateRegistration({ email, password, birthYear, country, termsAccepted }, today),
    );
    setRegisterIssues(issues);
    if (auth === undefined) {
      const result = registerResult(issues);
      setRegisterTone("preview");
      if (result.kind === "preview") {
        onNavigate(result.path);
      }
      return;
    }
    if (issues.length > 0) {
      setRegisterNotice(null);
      return;
    }
    setPending("register");
    const result = await auth.signUp({ email: email.trim(), password });
    setPending(null);
    setPassword("");
    if (!result.ok) {
      setRegisterTone("error");
      setRegisterNotice(result.message);
      return;
    }
    setRegisterTone("success");
    setRegisterNotice("Verification is required. Enter the code from the email.");
    onNavigate(playerJourney.verification);
  }
  async function submitVerification(): Promise<void> {
    const issues = validateVerificationCode(code);
    setVerifyIssues(issues);
    if (auth === undefined) {
      const result = verifyResult(issues);
      setVerifyTone("preview");
      setVerifyNotice(result.kind === "preview" ? result.notice : null);
      return;
    }
    if (issues.length > 0) {
      setVerifyNotice(null);
      return;
    }
    if (email.trim().length === 0) {
      setVerifyTone("error");
      setVerifyNotice("Enter the email address on Create Account, then confirm the code.");
      return;
    }
    setPending("verify");
    const result = await auth.confirm({ email: email.trim(), code: code.trim() });
    setPending(null);
    setCode("");
    setVerifyTone(result.ok ? "success" : "error");
    setVerifyNotice(result.ok ? "Email verified. Sign in with the same password." : result.message);
  }
  async function submitReset(): Promise<void> {
    const issues = validateResetEmail(resetEmail);
    setResetIssues(issues);
    if (auth === undefined) {
      const result = resetResult(issues);
      setResetTone("preview");
      setResetNotice(result.kind === "preview" ? result.notice : null);
      return;
    }
    if (issues.length > 0) {
      setResetNotice(null);
      return;
    }
    setPending("reset");
    const result = await auth.forgotPassword({ email: resetEmail.trim() });
    setPending(null);
    setResetTone(result.ok ? "success" : "error");
    setResetNotice(
      result.ok
        ? "If the account can be recovered, a code can confirm the new password."
        : result.message,
    );
  }
  async function submitRecovery(): Promise<void> {
    const issues = validateResetEmail(resetEmail);
    if (recoveryCode.trim().length === 0) {
      issues.push({ field: "code", message: "Enter the recovery code." });
    }
    if (recoveryPassword.length < 12) {
      issues.push({ field: "password", message: "Use at least 12 characters." });
    }
    setResetIssues(issues);
    if (auth === undefined || issues.length > 0) {
      return;
    }
    setPending("recover");
    const result = await auth.confirmForgotPassword({
      email: resetEmail.trim(),
      code: recoveryCode.trim(),
      password: recoveryPassword,
    });
    setPending(null);
    setRecoveryPassword("");
    setResetTone(result.ok ? "success" : "error");
    setResetNotice(result.ok ? "Password updated. Sign in with the new password." : result.message);
  }

  return (
    <View style={{ gap: spacing["2xl"], maxWidth: "100%" }}>
      <View style={{ gap: spacing.sm }}>
        <TypeText role="labelSm" uppercase color={colors.primary}>
          {auth === undefined
            ? arrangement === "columns"
              ? "No social SSO · email verification required"
              : "Guest ready"
            : "Email and password"}
        </TypeText>
        <TypeText role="headlineLg" responsive>
          BrainArena Access
        </TypeText>
        <TypeText role="bodyMd" color={colors.onSurfaceVariant}>
          {auth === undefined
            ? "Play can start as a development guest preview. Sign-in and registration stay on this screen and do not create an account."
            : "Sign in or create an account with email and password. Play as Guest requests a server-issued session."}
        </TypeText>
      </View>
      <Quirk pose="welcome" placement="inline" size={96} accessibilityLabel="Quirk mascot" />
      {arrangement === "tabs" && phoneEntryTab(selected) !== "forgot" ? (
        <PhoneTabs selected={selected} onNavigate={onNavigate} includeErrors={auth === undefined} />
      ) : null}
      <View
        style={{
          flexDirection: arrangement === "columns" ? "row" : "column",
          flexWrap: "wrap",
          alignItems: "flex-start",
          gap: spacing.lg,
          maxWidth: "100%",
        }}
      >
        {show("guest") ? (
          <Section title="Jump Right In" eyebrow={auth === undefined ? "24h token" : "Play now"}>
            <TypeText role="bodyMd" color={colors.onSurfaceVariant}>
              {auth === undefined
                ? "Play all 5 zones in a development preview. No guest token is issued, and progress is not stored on a server."
                : "Play all 5 zones with a server-issued guest session. Progress stays on that session until it is transferred."}
            </TypeText>
            <AuthStatus notice={guestNotice} tone={guestTone} />
            <Button
              variant="primary"
              fill
              disabled={pending !== null}
              onPress={() => {
                void submitGuest();
              }}
            >
              {pending === "guest" ? "Starting guest" : "Play as Guest"}
            </Button>
            <Button
              variant="tertiary"
              fill
              onPress={() => {
                onNavigate(playerJourney.transfer);
              }}
            >
              {auth === undefined ? "Preview progress transfer" : "Transfer guest progress"}
            </Button>
          </Section>
        ) : null}
        {show("sign-in") ? (
          <Section title="Sign In" eyebrow="Email + password">
            <TextField
              label="Email"
              value={signInEmail}
              onChangeText={setSignInEmail}
              keyboardType="email-address"
              autoCapitalize="none"
              autoCorrect={false}
              error={issueFor(signInIssues, "email")}
            />
            <TextField
              label="Password"
              value={signInPassword}
              onChangeText={setSignInPassword}
              secureTextEntry
              autoCapitalize="none"
              autoCorrect={false}
              error={issueFor(signInIssues, "password")}
            />
            <Button
              variant="tertiary"
              onPress={() => {
                onNavigate(playerJourney.forgotPassword);
              }}
            >
              Forgot Password?
            </Button>
            <AuthStatus notice={signInNotice} tone={signInTone} />
            <Button
              variant="secondary"
              fill
              disabled={pending !== null}
              onPress={() => {
                void submitSignIn();
              }}
            >
              {pending === "sign-in" ? "Signing in" : "Sign In"}
            </Button>
            {auth === undefined || !sessionHeld ? null : (
              <Button
                variant="tertiary"
                disabled={pending !== null}
                onPress={() => {
                  void submitSignOut();
                }}
              >
                {pending === "sign-out" ? "Signing out" : "Sign Out"}
              </Button>
            )}
            <Button
              variant="tertiary"
              onPress={() => {
                onNavigate(playerJourney.registration);
              }}
            >
              Create Account
            </Button>
          </Section>
        ) : null}
        {show("register") ? (
          <Section
            title="Create Account"
            eyebrow={auth === undefined ? "No social SSO" : "Email and password"}
          >
            {auth === undefined ? null : (
              <TextField
                label="Display Name"
                value={displayName}
                onChangeText={setDisplayName}
                autoCorrect={false}
                error={issueFor(registerIssues, "displayName")}
              />
            )}
            <TextField
              label="Email (Always Private)"
              value={email}
              onChangeText={setEmail}
              keyboardType="email-address"
              autoCapitalize="none"
              autoCorrect={false}
              error={issueFor(registerIssues, "email")}
            />
            <TextField
              label="Password"
              value={password}
              onChangeText={setPassword}
              hint="New password (min 12 chars)"
              secureTextEntry
              autoCapitalize="none"
              autoCorrect={false}
              error={issueFor(registerIssues, "password")}
            />
            <TextField
              label="Birth Year"
              value={birthYear}
              onChangeText={setBirthYear}
              hint="Used once to show an age category. It is not stored."
              keyboardType="number-pad"
              error={issueFor(registerIssues, "birthYear")}
            />
            <TypeText role="bodySm" color={colors.onSurfaceVariant}>
              {ageCategory === null
                ? "Derived age category: 18+ or 15–17"
                : `Derived age category: ${ageCategory}. Full date of birth is not stored. 15–17 defaults public visibility off.`}
            </TypeText>
            <TextField
              label="Country"
              value={country}
              onChangeText={setCountry}
              hint={
                auth === undefined
                  ? undefined
                  : "Registered country code, such as IN. It is stored once."
              }
              autoCapitalize={auth === undefined ? "words" : "characters"}
              autoCorrect={false}
              error={issueFor(registerIssues, "country")}
            />
            <TermsCheck
              checked={termsAccepted}
              error={issueFor(registerIssues, "terms")}
              onToggle={() => {
                setTermsAccepted((current) => !current);
              }}
            />
            <AuthStatus notice={registerNotice} tone={registerTone} />
            <Button
              variant="primary"
              fill
              disabled={pending !== null}
              onPress={() => {
                void submitRegistration();
              }}
            >
              {pending === "profile"
                ? "Saving profile"
                : pending === "register"
                  ? "Creating account"
                  : sessionHeld
                    ? "Save profile"
                    : "Create Account"}
            </Button>
            <Button
              variant="tertiary"
              onPress={() => {
                onNavigate(playerJourney.signIn);
              }}
            >
              Sign In
            </Button>
          </Section>
        ) : null}
        {show("forgot") ? (
          <Section title="Reset Password" eyebrow="Forgot password">
            <TextField
              label="Email"
              value={resetEmail}
              onChangeText={setResetEmail}
              keyboardType="email-address"
              autoCapitalize="none"
              autoCorrect={false}
              error={issueFor(resetIssues, "email")}
            />
            {auth === undefined ? null : (
              <>
                <TextField
                  label="Recovery Code"
                  value={recoveryCode}
                  onChangeText={setRecoveryCode}
                  autoCapitalize="none"
                  autoCorrect={false}
                  error={issueFor(resetIssues, "code")}
                />
                <TextField
                  label="New Password"
                  value={recoveryPassword}
                  onChangeText={setRecoveryPassword}
                  hint="New password (min 12 chars)"
                  secureTextEntry
                  autoCapitalize="none"
                  autoCorrect={false}
                  error={issueFor(resetIssues, "password")}
                />
              </>
            )}
            <AuthStatus notice={resetNotice} tone={resetTone} />
            <Button
              variant="secondary"
              fill
              disabled={pending !== null}
              onPress={() => {
                void submitReset();
              }}
            >
              {pending === "reset" ? "Requesting reset" : "Reset Password"}
            </Button>
            {auth === undefined ? null : (
              <Button
                variant="primary"
                fill
                disabled={pending !== null}
                onPress={() => {
                  void submitRecovery();
                }}
              >
                {pending === "recover" ? "Updating password" : "Confirm New Password"}
              </Button>
            )}
            <Button
              variant="tertiary"
              onPress={() => {
                onNavigate(playerJourney.signIn);
              }}
            >
              Back to Sign In
            </Button>
          </Section>
        ) : null}
        {show("verify") ? (
          <Section title="Verify Your Email" eyebrow="Mandatory email verification">
            {auth === undefined ? <PreviewNotice message={previewNotices.register} /> : null}
            <TypeText role="bodyMd" color={colors.onSurfaceVariant}>
              {auth === undefined
                ? "Required for World and Country leaderboards and competitive points. No verification email was sent."
                : "Required for World and Country leaderboards and competitive points. Enter the code for the email address on Create Account."}
            </TypeText>
            <TextField
              label="Confirm Code"
              value={code}
              onChangeText={setCode}
              autoCapitalize="none"
              autoCorrect={false}
              error={issueFor(verifyIssues, "code")}
            />
            <AuthStatus notice={verifyNotice} tone={verifyTone} />
            <Button
              variant="primary"
              fill
              disabled={pending !== null}
              onPress={() => {
                void submitVerification();
              }}
            >
              {pending === "verify" ? "Checking code" : "Confirm Code"}
            </Button>
          </Section>
        ) : null}
        {show("errors") && auth === undefined ? <ErrorStates /> : null}
      </View>
    </View>
  );
}

type NoticeTone = "preview" | "success" | "error";

function combineIssues(first: readonly FieldIssue[], second: readonly FieldIssue[]): FieldIssue[] {
  const seen = new Set<string>();
  const issues: FieldIssue[] = [];
  for (const issue of [...first, ...second]) {
    if (seen.has(issue.field)) {
      continue;
    }
    seen.add(issue.field);
    issues.push(issue);
  }
  return issues;
}

function AuthStatus({ notice, tone }: { notice: string | null; tone: NoticeTone }) {
  if (notice === null) {
    return null;
  }
  if (tone === "preview") {
    return <PreviewNotice message={notice} />;
  }
  return (
    <TypeText role="bodySm" color={tone === "error" ? colors.error : colors.primary}>
      {notice}
    </TypeText>
  );
}

function PhoneTabs({
  selected,
  onNavigate,
  includeErrors,
}: {
  selected: EnterPanel;
  onNavigate: (path: string) => void;
  includeErrors: boolean;
}) {
  const tab = phoneEntryTab(selected);
  const current = tab === "forgot" ? "entry" : tab;
  const tabs = includeErrors ? phoneTabs : phoneTabs.filter((item) => item.id !== "errors");
  return (
    <SegmentTabs
      label="Access sections"
      tabs={tabs}
      selected={current}
      onSelect={(id) => {
        onNavigate(panelPath(id === "entry" ? "guest" : id));
      }}
    />
  );
}

function panelPath(panel: EnterPanel): string {
  if (panel === "sign-in") return playerJourney.signIn;
  if (panel === "register") return playerJourney.registration;
  if (panel === "verify") return playerJourney.verification;
  if (panel === "forgot") return playerJourney.forgotPassword;
  if (panel === "errors") return playerJourney.entryErrors;
  return playerJourney.guestEntry;
}

function Section({
  title,
  eyebrow,
  children,
}: {
  title: string;
  eyebrow: string;
  children: ReactNode;
}) {
  return (
    <View
      style={{
        flexGrow: 1,
        flexShrink: 1,
        flexBasis: 260,
        minWidth: 0,
        gap: spacing.md,
        borderRadius: radius.xl,
        borderWidth: 1,
        borderColor: colors.outlineVariant,
        backgroundColor: colors.surfaceContainerLowest,
        padding: spacing.lg,
      }}
    >
      <TypeText role="labelSm" uppercase color={colors.primary}>
        {eyebrow}
      </TypeText>
      <TypeText role="headlineMd">{title}</TypeText>
      {children}
    </View>
  );
}

function TermsCheck({
  checked,
  error,
  onToggle,
}: {
  checked: boolean;
  error: string | undefined;
  onToggle: () => void;
}) {
  const focus = useFocusState();
  const ring = focusRing(focus.focused);
  return (
    <View style={{ gap: spacing.xs }}>
      <View
        style={{
          alignSelf: "flex-start",
          maxWidth: "100%",
          borderRadius: radius.lg,
          borderWidth: ring.borderWidth,
          borderColor: ring.borderColor,
        }}
      >
        <Pressable
          role="checkbox"
          accessibilityLabel="I confirm my country and Terms"
          accessibilityState={{ checked }}
          tabIndex={0}
          onPress={onToggle}
          onFocus={focus.onFocus}
          onBlur={focus.onBlur}
          style={{
            minHeight: layout.touchTarget,
            flexDirection: "row",
            alignItems: "center",
            gap: spacing.sm,
            paddingHorizontal: spacing.sm,
          }}
        >
          <View
            style={{
              width: 22,
              height: 22,
              borderRadius: radius.sm,
              borderWidth: 2,
              borderColor: checked ? colors.primary : colors.outline,
              backgroundColor: checked ? colors.primary : colors.surfaceContainerLowest,
            }}
          />
          <TypeText role="bodyMd">I confirm my country and Terms.</TypeText>
        </Pressable>
      </View>
      {error === undefined ? null : (
        <TypeText role="bodySm" color={colors.error}>
          {error}
        </TypeText>
      )}
    </View>
  );
}

function ErrorStates() {
  const states = [
    "Invalid credentials. Incorrect email or password. Try again or reset your password.",
    "Expired verification link. This link expired. Request a new verification email to unlock leaderboards.",
    "Account already exists. An account with this email already exists. Sign in to merge guest progress.",
    "Session expired (30-day inactive / 90-day max). Your session ended. Sign in again to continue.",
    "Account restricted. Competitive play is paused for 24h. You can still review a notice or submit an appeal.",
  ];
  return (
    <Section title="Auth and error states" eyebrow="Design states">
      <TypeText role="bodySm" color={colors.onSurfaceVariant}>
        These messages are the artboard states. None of them was produced by a sign-in.
      </TypeText>
      {states.map((state) => (
        <TypeText key={state} role="bodyMd">
          {state}
        </TypeText>
      ))}
    </Section>
  );
}
