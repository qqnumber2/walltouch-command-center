import {
  CircleDot,
  Lightbulb,
  Link2,
  MapPin,
  RefreshCw,
  Search,
  Unplug,
  Wifi,
  type LucideIcon
} from "lucide-react";
import { useMemo, useState, type FormEvent, type JSX } from "react";
import type { HueDiscoverRequest, HuePairRequest, HueRuntimeSnapshot } from "../../../shared/hue";

const minimumTouchTarget = 72;

type HueActionResult = void | Promise<void>;

export interface HueSettingsActions {
  readonly discover: (request?: HueDiscoverRequest) => HueActionResult;
  readonly pair: (request: HuePairRequest) => HueActionResult;
  readonly refresh: () => HueActionResult;
  readonly disconnect: () => HueActionResult;
}

export interface HueSettingsProps {
  readonly snapshot: HueRuntimeSnapshot;
  readonly actions: HueSettingsActions;
}

type BusyAction = "discover" | "manual" | "pair" | "refresh" | "disconnect";

function targetStyle(): { readonly minHeight: number } {
  return { minHeight: minimumTouchTarget };
}

function plural(count: number, singular: string): string {
  return `${count} ${singular}${count === 1 ? "" : "s"}`;
}

function InventoryPill({ icon: Icon, children }: { readonly icon: LucideIcon; readonly children: string }): JSX.Element {
  return <span className="hue-inventory-pill"><Icon aria-hidden="true" /><span>{children}</span></span>;
}

export function HueSettings({ snapshot, actions }: HueSettingsProps): JSX.Element {
  const { connection, smartHome } = snapshot;
  const [selectedBridgeId, setSelectedBridgeId] = useState<string | null>(connection.bridge?.id ?? connection.candidates[0]?.id ?? null);
  const [manualAddress, setManualAddress] = useState("");
  const [busy, setBusy] = useState<BusyAction | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  const selectedBridge = useMemo(
    () => connection.bridge ?? connection.candidates.find(({ id }) => id === selectedBridgeId) ?? connection.candidates[0] ?? null,
    [connection.bridge, connection.candidates, selectedBridgeId]
  );
  const run = (key: BusyAction, action: () => HueActionResult, message: string): void => {
    if (busy !== null) return;
    setBusy(key);
    setActionError(null);
    let result: HueActionResult;
    try {
      result = action();
    } catch {
      setActionError(message);
      setBusy(null);
      return;
    }
    void Promise.resolve(result).catch(() => setActionError(message)).finally(() => setBusy(null));
  };

  const pairSelected = (): void => {
    if (!selectedBridge) return;
    run("pair", () => actions.pair({ bridgeId: selectedBridge.id }), "Hue pairing could not be completed. Try again.");
  };

  const submitManualAddress = (event: FormEvent<HTMLFormElement>): void => {
    event.preventDefault();
    const address = manualAddress.trim();
    if (!address) {
      setActionError("Enter the IP address shown for your Hue Bridge.");
      return;
    }
    run("manual", () => actions.discover({ manualAddress: address }), "That Hue Bridge address could not be reached. Check it and try again.");
  };

  const isConnected = connection.state === "connected" || connection.state === "offline";
  const isWaitingForButton = connection.state === "link-button-required";
  const isPairRetry = connection.state === "error" && selectedBridge !== null;
  const isPairing = connection.state === "pairing" || busy === "pair";
  const isWorking = busy !== null || connection.state === "discovering" || isPairing;
  const lightsOn = smartHome.lights.filter(({ on }) => on).length;

  return (
    <section id="settings-hue" tabIndex={-1} className={`settings-group hue-settings hue-settings-${connection.state}`} aria-label="Philips Hue connection" data-testid="hue-settings">
      <header className="hue-settings-heading">
        <div className="hue-heading-mark"><Lightbulb aria-hidden="true" /></div>
        <div>
          <span className="kicker">LIGHTS + SCENES</span>
          <h2>Philips Hue</h2>
          <p>{isConnected ? "Local bridge connection" : "Connect your Hue Bridge without leaving WallTouch."}</p>
        </div>
      </header>

      <div className="hue-settings-body">
        {isConnected ? (
          <>
            <div className="hue-connected-summary">
              <div>
                <span className={`hue-state hue-state-${connection.state}`}><CircleDot aria-hidden="true" />{connection.state === "connected" ? "Connected" : "Offline"}</span>
                <h3>{connection.bridge?.name ?? "Hue Bridge"}</h3>
                <p>{connection.state === "offline" ? (connection.message ?? "Cached Hue inventory is still available.") : `Last refreshed ${connection.updatedAt ? new Date(connection.updatedAt).toLocaleString([], { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }) : "just now"}`}</p>
              </div>
              <div className="hue-inventory" aria-label="Hue inventory">
                <InventoryPill icon={Wifi}>{plural(smartHome.rooms.length, "room")}</InventoryPill>
                <InventoryPill icon={Lightbulb}>{plural(smartHome.lights.length, "light")}</InventoryPill>
                <InventoryPill icon={CircleDot}>{`${lightsOn} on`}</InventoryPill>
                <InventoryPill icon={Link2}>{plural(smartHome.scenes.length, "scene")}</InventoryPill>
              </div>
            </div>
            <div className="hue-settings-actions">
              <button className="secondary-button hue-touch-control" type="button" style={targetStyle()} disabled={busy !== null} onClick={() => run("refresh", actions.refresh, "Hue could not be refreshed. Try again.")}><RefreshCw aria-hidden="true" className={busy === "refresh" ? "spin" : undefined} />{busy === "refresh" ? "Refreshing…" : "Refresh Hue"}</button>
              <button className="secondary-button danger-button hue-touch-control" type="button" style={targetStyle()} disabled={busy !== null} onClick={() => run("disconnect", actions.disconnect, "Hue could not be disconnected. Try again.")}><Unplug aria-hidden="true" />{busy === "disconnect" ? "Disconnecting…" : "Disconnect Hue"}</button>
            </div>
          </>
        ) : isWaitingForButton || isPairRetry ? (
          <div className="hue-link-step">
            <div className="hue-link-illustration"><Wifi aria-hidden="true" /><span><CircleDot aria-hidden="true" /></span></div>
            <div>
              <span className="hue-step-label">{isWaitingForButton ? "ONE PHYSICAL STEP" : "PAIRING NEEDS ATTENTION"}</span>
              <h3>{isWaitingForButton ? "Press the round button on your Hue Bridge, then tap Pair" : "Try pairing this bridge again"}</h3>
              {selectedBridge && <p className="hue-selected-bridge">{selectedBridge.name} · {selectedBridge.address}</p>}
              <p>Press the physical bridge button just before pairing. If pairing asks again, press it again and retry.</p>
              {isPairRetry && connection.message && <p>{connection.message}</p>}
            </div>
            <div className="hue-pairing-actions">
              <button className="primary-button hue-touch-control" type="button" style={targetStyle()} disabled={isWorking} onClick={pairSelected}>{isPairing ? "Pairing…" : actionError || isPairRetry ? "Retry pairing" : "Pair"}</button>
              <button className="secondary-button hue-touch-control" type="button" style={targetStyle()} disabled={isWorking} onClick={() => run("discover", () => actions.discover(), "Hue bridges could not be found. Check your network and try again.")}><Search aria-hidden="true" className={busy === "discover" ? "spin" : undefined} />{busy === "discover" ? "Finding bridges…" : "Find bridges again"}</button>
              <p>Wrong bridge or changed IP address? Find bridges again to choose another bridge or enter its address.</p>
            </div>
          </div>
        ) : (
          <>
            <div className="hue-discovery-intro">
              <div>
                <h3>{connection.state === "discovering" ? "Looking nearby…" : connection.state === "pairing" ? "Pairing bridge…" : connection.state === "error" ? "Hue needs attention" : "Find your bridge"}</h3>
                <p>{connection.message ?? "WallTouch searches your local network only after you tap below."}</p>
                <p>Keep this PC and your powered Hue Bridge on the same home network. First check that the Hue app can control your lights. No cloud sign-in is needed here.</p>
              </div>
              <button className="primary-button hue-touch-control" type="button" style={targetStyle()} disabled={busy !== null || connection.state === "discovering" || connection.state === "pairing"} onClick={() => run("discover", () => actions.discover(), "Hue bridges could not be found. Check your network and try again.")}><Search aria-hidden="true" className={busy === "discover" || connection.state === "discovering" ? "spin" : undefined} />{busy === "discover" || connection.state === "discovering" ? "Finding bridges…" : connection.state === "error" && !selectedBridge ? "Try discovery again" : "Find bridges"}</button>
            </div>

            {connection.candidates.length > 0 && <div className="hue-candidate-step">
              <div className="hue-candidate-heading"><span className="hue-step-label">SELECT A BRIDGE</span><small>{plural(connection.candidates.length, "bridge")} found</small></div>
              <div className="hue-candidate-list" role="radiogroup" aria-label="Discovered Hue Bridges">
                {connection.candidates.map((bridge) => <button
                  key={bridge.id}
                  type="button"
                  role="radio"
                  aria-checked={selectedBridge?.id === bridge.id}
                  className="hue-candidate hue-touch-control"
                  style={targetStyle()}
                  disabled={isWorking}
                  onClick={() => { setSelectedBridgeId(bridge.id); setActionError(null); }}
                ><Wifi aria-hidden="true" /><span><strong>{bridge.name}</strong><small>{bridge.address}</small></span><span className="hue-candidate-check" aria-hidden="true"><CircleDot /></span></button>)}
              </div>
              {selectedBridge && <button className="primary-button hue-touch-control hue-continue" type="button" style={targetStyle()} disabled={isWorking} onClick={pairSelected}>Continue with {selectedBridge.name}</button>}
            </div>}

            <form className="hue-manual-form" onSubmit={submitManualAddress}>
              <div className="hue-manual-copy"><MapPin aria-hidden="true" /><div><label htmlFor="hue-bridge-address">Bridge IP address</label><small>Use the address from your router if discovery does not find it.</small></div></div>
              <div className="hue-manual-entry">
                <input id="hue-bridge-address" name="hue-bridge-address" type="text" autoComplete="off" placeholder="192.168.1.42" value={manualAddress} style={targetStyle()} disabled={isWorking} onChange={(event) => setManualAddress(event.target.value)} />
                <button className="secondary-button hue-touch-control" type="submit" style={targetStyle()} disabled={isWorking}>{busy === "manual" ? "Checking…" : "Use this address"}</button>
              </div>
            </form>
          </>
        )}

        {actionError && <p className="field-error hue-action-error" role="alert">{actionError}</p>}
      </div>
    </section>
  );
}
