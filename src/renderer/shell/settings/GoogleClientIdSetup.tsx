import { useState, type FormEvent, type JSX } from "react";
import type { GoogleSetupPage } from "../../../shared/contracts";

export interface GoogleClientIdSetupProps {
  readonly disabled?: boolean;
  readonly onSave: (clientId: string) => void | Promise<void>;
  readonly onImport: () => void | Promise<void>;
  readonly onOpenPage?: (page: GoogleSetupPage) => void;
}

const desktopClientIdPattern = /^[A-Za-z0-9-]+\.apps\.googleusercontent\.com$/;

export function GoogleClientIdSetup({ disabled = false, onSave, onImport, onOpenPage }: GoogleClientIdSetupProps): JSX.Element {
  const [clientId, setClientId] = useState("");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [step, setStep] = useState<0 | 1 | 2 | 3>(0);
  const [advancedOpen, setAdvancedOpen] = useState(false);
  const pageButton = (page: GoogleSetupPage, label: string): JSX.Element | null => onOpenPage
    ? <button className="secondary-button" type="button" disabled={disabled || pending} onClick={() => onOpenPage(page)}>{label} — opens browser</button>
    : null;

  const submit = async (event: FormEvent<HTMLFormElement>): Promise<void> => {
    event.preventDefault();
    const normalized = clientId.trim();
    if (!desktopClientIdPattern.test(normalized) || normalized.length > 256) {
      setError("Enter a Google Desktop client ID ending in .apps.googleusercontent.com.");
      return;
    }
    setError(null);
    setPending(true);
    try {
      await onSave(normalized);
    } catch {
      setError("The client ID could not be saved. Check it and try again.");
    } finally {
      setPending(false);
    }
  };

  return (
    <div className="google-client-setup">
      <h3>Google Cloud setup required</h3>
      <p>One-time setup connects Calendar and Tasks to WallTouch. Import your Desktop app credential file if you already have it, or follow the three steps below. Google setup and sign-in open only when you tap a browser button.</p>
      {step === 0 ? <button className="primary-button" type="button" disabled={disabled || pending} onClick={() => setStep(1)}>Guide me through setup</button> : <section className="google-setup-guide" aria-label="Google setup guide">
        <span className="kicker" role="status">Step {step} of 3</span>
        {step === 1 && <>
          <h4>Choose a project and enable both APIs</h4>
          <p>Create or select a project in Google Cloud. Keep that same project selected for every step; the page buttons do not choose it for you.</p>
          <ol><li>Open Google Calendar API and choose Enable.</li><li>Open Google Tasks API and choose Enable. If either page says Manage, that API is already enabled.</li></ol>
          <div className="google-setup-actions">{pageButton("project", "Open Google Cloud")}{pageButton("calendar-api", "Open Calendar API")}{pageButton("tasks-api", "Open Tasks API")}</div>
          <button className="primary-button" type="button" onClick={() => setStep(2)}>Next: allow your account</button>
        </>}
        {step === 2 && <>
          <h4>Allow your personal Google account</h4>
          <ol><li>In Google Auth Platform → Branding, start setup if needed. Use WallTouch as the app name and your email for support and contact information.</li><li>For a personal Gmail account, choose External as the audience.</li><li>In Audience, while publishing status is Testing, add your sign-in email under Test users and save.</li></ol>
          <p>This walkthrough does not verify these settings. WallTouch checks account access and API health after sign-in.</p>
          <div className="google-setup-actions">{pageButton("branding", "Open Google branding")}{pageButton("audience", "Open Google audience")}</div>
          <button className="primary-button" type="button" onClick={() => setStep(3)}>Next: download credentials</button>
        </>}
        {step === 3 && <>
          <h4>Download your Desktop app credentials</h4>
          <ol><li>In Google Auth Platform → Clients, choose Create client.</li><li>Choose Desktop app as the application type, name it WallTouch, and create it.</li><li>Download the client JSON. If you already created the Desktop client, download its file instead of creating another.</li></ol>
          {pageButton("clients", "Open Google clients")}
          <p>Import the downloaded file below. Then tap Connect Google, choose your account, and allow Calendar and Tasks. Return to WallTouch and look for Live beside both services—not just a successful browser sign-in.</p>
        </>}
        <div className="google-setup-actions">
          {step > 1 && <button className="secondary-button" type="button" onClick={() => setStep(step === 3 ? 2 : 1)}>Back</button>}
          <button className="secondary-button" type="button" onClick={() => setStep(0)}>Close guide</button>
        </div>
      </section>}
      <div className="google-client-import">
        <p>Already downloaded the Desktop app credential JSON?</p>
        <button className="secondary-button" type="button" disabled={disabled || pending} onClick={() => void onImport()}>
          Import downloaded credential JSON
        </button>
      </div>
      <button className="secondary-button" type="button" aria-expanded={advancedOpen} onClick={() => setAdvancedOpen(!advancedOpen)}>Advanced: client ID only</button>
      {advancedOpen && <form className="google-client-form" onSubmit={(event) => void submit(event)}>
        <p>Advanced: changing the client ID alone does not import its matching credentials. Use the JSON import above to complete setup.</p>
        <label>
          Google Desktop client ID
          <input
            aria-label="Google Desktop client ID"
            autoCapitalize="none"
            autoComplete="off"
            autoCorrect="off"
            disabled={disabled || pending}
            inputMode="text"
            spellCheck={false}
            value={clientId}
            onChange={(event) => {
              setClientId(event.target.value);
              setError(null);
            }}
          />
        </label>
        {error && <p className="field-error" role="alert">{error}</p>}
        <button className="secondary-button" type="submit" disabled={disabled || pending}>
          {pending ? "Saving client ID" : "Save client ID"}
        </button>
      </form>}
    </div>
  );
}
