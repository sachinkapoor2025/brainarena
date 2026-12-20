"use client";

import { passwordFieldType, passwordToggleAriaLabel } from "../../src/password-visibility";

export function PasswordField(props: {
  readonly id: string;
  readonly label: string;
  readonly name: string;
  readonly autoComplete: string;
  readonly value: string;
  readonly visible: boolean;
  readonly onChange: (value: string) => void;
  readonly onToggle: () => void;
}) {
  const toggleLabel = passwordToggleAriaLabel(props.visible, props.label);
  return (
    <div className="field">
      <label className="field-label" htmlFor={props.id}>
        {props.label}
      </label>
      <div className="field-password">
        <input
          id={props.id}
          className="field-control"
          name={props.name}
          type={passwordFieldType(props.visible)}
          autoComplete={props.autoComplete}
          value={props.value}
          onChange={(event) => props.onChange(event.target.value)}
          required
        />
        <button
          className="field-password-toggle"
          type="button"
          aria-label={toggleLabel}
          aria-pressed={props.visible}
          aria-controls={props.id}
          onClick={props.onToggle}
        >
          {props.visible ? <EyeOffIcon /> : <EyeIcon />}
        </button>
      </div>
    </div>
  );
}

function EyeIcon() {
  return (
    <svg width="20" height="20" viewBox="0 0 24 24" aria-hidden="true">
      <path
        fill="currentColor"
        d="M12 5c5.05 0 9.27 3.11 11 7.5C21.27 16.89 17.05 20 12 20S2.73 16.89 1 12.5C2.73 8.11 6.95 5 12 5zm0 2.2c-3.76 0-7.05 2.16-8.64 5.3C4.95 15.64 8.24 17.8 12 17.8s7.05-2.16 8.64-5.3C19.05 9.36 15.76 7.2 12 7.2zm0 1.8a3.5 3.5 0 1 1 0 7 3.5 3.5 0 0 1 0-7z"
      />
    </svg>
  );
}

function EyeOffIcon() {
  return (
    <svg width="20" height="20" viewBox="0 0 24 24" aria-hidden="true">
      <path
        fill="currentColor"
        d="M3.28 2.22 21.78 20.7l-1.06 1.06-3.17-3.17A12.7 12.7 0 0 1 12 20C6.95 20 2.73 16.89 1 12.5a13.4 13.4 0 0 1 4.18-5.3L2.22 3.28zm6.3 6.3 1.5 1.5A3.48 3.48 0 0 0 12 15.5a3.48 3.48 0 0 0 2.48-1.02l1.5 1.5A5.48 5.48 0 0 1 12 17.5 5.5 5.5 0 0 1 6.5 12c0-1.3.45-2.5 1.2-3.45zM12 5c5.05 0 9.27 3.11 11 7.5a13.5 13.5 0 0 1-3.3 4.46l-1.46-1.46A11.2 11.2 0 0 0 20.64 12.5C19.05 9.36 15.76 7.2 12 7.2c-.7 0-1.38.08-2.03.24L8.4 5.87A12.4 12.4 0 0 1 12 5z"
      />
    </svg>
  );
}
