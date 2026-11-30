import React, { useId, useState } from "react";
import { useNavigate } from "react-router-dom";
import styled from "styled-components";
import { FieldError, Icon, LibButton } from "../../components/ui";
import { isPaymentHash } from "./feedModel";

/** "Paid from another device?": opens /x402/payment/<hash> for a payment ID typed or pasted in. */
export const OpenPayment: React.FC<{ label?: string }> = ({ label = "Paid from another device? Open a payment by its ID" }) => {
  const id = useId();
  const nav = useNavigate();
  const [value, setValue] = useState("");
  const [error, setError] = useState<string | null>(null);
  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    const hash = value.trim();
    if (!isPaymentHash(hash)) {
      setError(
        hash === ""
          ? "Paste a payment ID first."
          : "A payment ID is 0x followed by 64 characters from 0-9 and a-f. Copy it whole from your receipt or the payment page.",
      );
      return;
    }
    nav(`/x402/payment/${hash.toLowerCase()}`);
  };
  return (
    <Form onSubmit={submit} noValidate data-testid="open-payment">
      <label htmlFor={id}>{label}</label>
      <div className="row">
        <input
          id={id}
          value={value}
          onChange={(e) => {
            setValue(e.target.value);
            setError(null);
          }}
          placeholder="0x… payment ID"
          spellCheck={false}
          autoComplete="off"
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? `${id}-err` : undefined}
        />
        <LibButton variant="secondary" text="Open" type="submit" />
      </div>
      {error && (
        <FieldError id={`${id}-err`} role="alert">
          <Icon.alert />
          {error}
        </FieldError>
      )}
    </Form>
  );
};

const Form = styled.form`
  display: flex;
  flex-direction: column;
  gap: 6px;
  label {
    color: var(--text-2);
    font-size: var(--fs-sm);
  }
  .row {
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
  }
  input {
    flex: 1 1 180px;
    min-width: 0;
    min-height: 44px;
    padding: 8px 12px;
    background: var(--ground);
    border: 1px solid var(--stroke);
    border-radius: var(--r);
    color: var(--text);
    font: 400 var(--fs-sm) var(--font-code);
    font-variant-ligatures: none;
  }
  input::placeholder {
    color: var(--text-3);
  }
  input:hover {
    border-color: var(--stroke-strong);
  }
  input[aria-invalid="true"] {
    border-color: var(--err);
  }
  button {
    min-height: 44px;
  }
`;
