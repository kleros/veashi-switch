import React, { useId, useState } from "react";
import { Field } from "@kleros/ui-components-library";
import { useNavigate } from "react-router-dom";
import styled from "styled-components";
import { LibButton } from "../../components/ui";

// Open another payment by its ID (the escrow's payment hash), in place (no dialog): the field and its button in one row, stacked when narrow.

export const isPaymentHash = (s: string) => /^0x[0-9a-fA-F]{64}$/.test(s.trim());

export const paymentPath = (hash: string) => `/x402/payment/${hash.trim().toLowerCase()}`;

const Form = styled.form`
  display: flex;
  flex-wrap: wrap;
  gap: 8px 12px;
  align-items: flex-start;
  max-width: 760px;
  .field {
    flex: 1 1 360px;
    min-width: 0;
  }
  .field > div,
  .field input {
    width: 100%;
  }
  label {
    display: block;
    font-weight: 600;
    font-size: var(--fs-sm);
    margin-bottom: 4px;
  }
  input {
    font-family: var(--font-code);
  }
  button {
    min-height: 44px;
    margin-top: 25px;
  }
  .msg {
    margin-top: 6px;
    font-size: var(--fs-sm);
    color: var(--err);
  }
  .msg:empty {
    margin: 0;
  }
  @media (max-width: 480px) {
    button {
      margin-top: 0;
      width: 100%;
    }
  }
`;

export const FindPayment: React.FC<{ autoFocus?: boolean; onDone?: () => void }> = ({ autoFocus, onDone }) => {
  const [value, setValue] = useState("");
  const [tried, setTried] = useState(false);
  const nav = useNavigate();
  const id = useId();
  const bad = tried && !isPaymentHash(value);
  return (
    <Form
      noValidate
      data-testid="x402-find"
      onSubmit={(e) => {
        e.preventDefault();
        setTried(true);
        if (!isPaymentHash(value)) return;
        nav(paymentPath(value));
        setValue("");
        setTried(false);
        onDone?.();
      }}
    >
      <div className="field">
        <label htmlFor={`${id}-hash`}>Payment ID</label>
        <Field
          id={`${id}-hash`}
          placeholder="0x… payment ID"
          value={value}
          autoFocus={autoFocus}
          spellCheck={false}
          autoComplete="off"
          variant={bad ? "error" : undefined}
          aria-invalid={bad || undefined}
          aria-describedby={`${id}-msg`}
          onChange={(e) => {
            setValue(e.target.value);
            setTried(false);
          }}
        />
        <p id={`${id}-msg`} className="msg" role="status">
          {bad ? "A payment ID is 0x followed by 64 characters from 0-9 and a-f." : ""}
        </p>
      </div>
      <LibButton variant="secondary" text="Open" type="submit" disabled={value.trim() === ""} data-testid="x402-find-open" />
    </Form>
  );
};
