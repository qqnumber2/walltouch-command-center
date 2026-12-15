import type { JSX } from "react";
import type { GoogleSetupPage } from "../../../shared/contracts";

export type GoogleSetupIssue = "api-not-enabled" | "account-not-allowed" | "oauth-client-required";

export interface GoogleSetupHelpProps {
  readonly issue: GoogleSetupIssue;
  readonly provider: "calendar" | "tasks" | null;
  readonly disabled: boolean;
  readonly onOpenPage?: (page: GoogleSetupPage) => void;
  readonly onCheck: () => void;
  readonly onImport: () => void;
  readonly onClose: () => void;
}

export function GoogleSetupHelp({ issue, provider, disabled, onOpenPage, onCheck, onImport, onClose }: GoogleSetupHelpProps): JSX.Element {
  const label = provider === "tasks" ? "Tasks" : "Calendar";
  const page = provider === "tasks" ? "tasks-api" : "calendar-api";
  return <section className="google-setup-help" aria-label="Google setup help">
    <header><h3>{issue === "api-not-enabled" ? `Enable Google ${label} API` : issue === "account-not-allowed" ? "Allow your Google account" : "Import the complete Desktop credentials"}</h3></header>
    {issue === "api-not-enabled" ? <>
      <p>Your account signed in, but this API is not enabled for its Google Cloud project. Signing in again will not enable it.</p>
      <ol>
        <li>In Google Cloud, select the same project used to create WallTouch’s Desktop credentials.</li>
        <li>Open Google {label} API and choose Enable. If it already says Manage, it is enabled.</li>
        <li>Return here and check {label} again. Google may take a few minutes to apply the change.</li>
      </ol>
      <div className="google-setup-actions">
        {onOpenPage && <button type="button" className="secondary-button" disabled={disabled} onClick={() => onOpenPage(page)}>Open {label} API setup — opens browser</button>}
        <button type="button" className="primary-button" disabled={disabled} onClick={onCheck}>Check {label} again</button>
      </div>
    </> : issue === "account-not-allowed" ? <>
      <p>Check the sign-in account and the audience allowed by your Google Cloud project.</p>
      <ol>
        <li>Select the project that owns WallTouch’s Desktop credentials.</li>
        <li>For your personal Gmail account, use an External audience. While publishing status is Testing, open Test users and add the account you want to connect.</li>
        <li>Save, then try again using that same Google account. If Google still blocks access, review the error it shows.</li>
      </ol>
      <div className="google-setup-actions">
        {onOpenPage && <button type="button" className="secondary-button" disabled={disabled} onClick={() => onOpenPage("audience")}>Open Google audience — opens browser</button>}
        <button type="button" className="primary-button" disabled={disabled} onClick={onCheck}>Try Google again — opens browser</button>
      </div>
    </> : <>
      <p>A client ID alone is not enough. In Google Auth Platform → Clients, choose the Desktop app client and download its JSON file. Import the file, then choose Connect Google.</p>
      <div className="google-setup-actions">
        {onOpenPage && <button type="button" className="secondary-button" disabled={disabled} onClick={() => onOpenPage("clients")}>Open Google clients — opens browser</button>}
        <button type="button" className="primary-button" disabled={disabled} onClick={onImport}>Import / repair Google credentials</button>
        <button type="button" className="secondary-button" disabled={disabled} onClick={onCheck}>Connect Google — opens browser</button>
      </div>
    </>}
    <button type="button" className="secondary-button" onClick={onClose}>Close setup help</button>
  </section>;
}
