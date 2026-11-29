"use client";

import { useCallback, useEffect, useState } from "react";
import { CheckCircle2, Link2, Loader2, ShieldCheck, Unplug } from "lucide-react";
import { SettingsDescription } from "@/app/components/settings/SettingsText";
import { SettingsHeading } from "@/app/components/settings/SettingsHeading";
import {
  connectPlacedon,
  disconnectPlacedon,
  getPlacedonConnection,
  getPlacedonGatewayStatus,
  type PlacedonConnection,
  type PlacedonGatewayStatus,
} from "@/app/lib/placedonConnection";

type PanelState =
  | { kind: "loading" }
  | { kind: "load-failed"; message: string }
  | { kind: "ready"; gateway: PlacedonGatewayStatus; connection: PlacedonConnection };

const buttonClass =
  "inline-flex min-h-9 items-center justify-center gap-2 rounded-xl border border-gray-200 bg-white px-3 py-2 text-sm font-medium text-gray-900 shadow-sm transition-colors hover:bg-gray-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/40 disabled:cursor-not-allowed disabled:opacity-50";

export function PlacedonConnectionPanel() {
  const [state, setState] = useState<PanelState>({ kind: "loading" });
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const load = useCallback(async () => {
    setState({ kind: "loading" });
    setError(null);
    try {
      const [gateway, connection] = await Promise.all([
        getPlacedonGatewayStatus(),
        getPlacedonConnection(),
      ]);
      setState({ kind: "ready", gateway, connection });
    } catch {
      setState({
        kind: "load-failed",
        message: "Placedon connection status could not be loaded. Try again.",
      });
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;
    setPending(true);
    setError(null);
    setNotice(null);
    try {
      const connection = await connectPlacedon(email.trim(), password);
      setEmail(connection.connected ? connection.email : email.trim());
      setState((current) =>
        current.kind === "ready"
          ? { ...current, connection }
          : current,
      );
      setNotice("Placedon is connected for your user.");
    } catch (cause) {
      setError(
        cause instanceof Error
          ? cause.message
          : "Placedon could not verify this connection. Check the credentials and try again.",
      );
    } finally {
      // Passwords live only for the submit attempt, never browser storage.
      setPassword("");
      setPending(false);
    }
  }

  async function disconnect() {
    if (pending) return;
    setPending(true);
    setError(null);
    setNotice(null);
    try {
      const result = await disconnectPlacedon();
      setState((current) =>
        current.kind === "ready"
          ? { ...current, connection: { connected: false } }
          : current,
      );
      setNotice(
        result.upstreamRevoked
          ? "Placedon was disconnected."
          : "Disconnected in Mike. Placedon could not confirm logout; its session will expire automatically.",
      );
      setEmail("");
    } catch {
      setError("The Placedon connection could not be removed. Try again.");
    } finally {
      setPending(false);
    }
  }

  const isConnected = state.kind === "ready" && state.connection.connected;
  const canConnect = state.kind === "ready" && state.gateway.configured;

  return (
    <section className="mb-8" aria-labelledby="placedon-connection-heading">
      <div className="mb-4 flex items-center gap-2">
        <Link2 className="h-5 w-5 text-gray-600" aria-hidden="true" />
        <SettingsHeading id="placedon-connection-heading">
          Placedon legal sources
        </SettingsHeading>
      </div>
      <div className="rounded-2xl border border-gray-200 bg-white p-4 shadow-sm sm:p-5">
        <p className="text-sm font-medium text-gray-900">
          Connect your Placedon account
        </p>
        <SettingsDescription>
          Use your own Placedon sign-in. Mike stores an encrypted session on the server for your user; it does not keep your password.
        </SettingsDescription>

        {state.kind === "loading" && (
          <p className="mt-4 flex items-center gap-2 text-sm text-gray-500" role="status">
            <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
            Checking connection…
          </p>
        )}

        {state.kind === "load-failed" && (
          <div className="mt-4" role="alert">
            <p className="text-sm text-red-700">{state.message}</p>
            <button className={`${buttonClass} mt-3`} type="button" onClick={() => void load()}>
              Try again
            </button>
          </div>
        )}

        {state.kind === "ready" && !state.gateway.configured && (
          <div className="mt-4 rounded-xl bg-amber-50 px-3 py-3 text-sm text-amber-900" role="status">
            Placedon is not configured for this server. Ask your administrator to set up the secure Placedon API connection.
          </div>
        )}

        {state.kind === "ready" && state.connection.connected && (
          <div className="mt-4 flex flex-col gap-3 rounded-xl bg-emerald-50 px-3 py-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex min-w-0 items-start gap-2 text-sm text-emerald-900">
              <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
              <div>
                <p className="font-medium">Connected as {state.connection.email}</p>
                <p className="mt-1 flex items-center gap-1.5 text-xs text-emerald-800">
                  <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
                  Session expires {new Date(state.connection.expiresAt).toLocaleDateString()}.
                </p>
              </div>
            </div>
            <button
              className={buttonClass}
              type="button"
              onClick={() => void disconnect()}
              disabled={pending}
              aria-busy={pending || undefined}
            >
              {pending ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : <Unplug className="h-4 w-4" aria-hidden="true" />}
              Disconnect
            </button>
          </div>
        )}

        {state.kind === "ready" && !isConnected && canConnect && (
          <form className="mt-4 grid gap-3 sm:grid-cols-2" onSubmit={(event) => void submit(event)}>
            <label className="grid gap-1.5 text-sm font-medium text-gray-700">
              Placedon email
              <input
                className="min-h-10 rounded-xl border border-gray-200 bg-white px-3 text-gray-900 shadow-sm outline-none focus-visible:ring-2 focus-visible:ring-blue-500/40"
                type="email"
                autoComplete="username"
                value={email}
                onChange={(event) => setEmail(event.target.value)}
                maxLength={320}
                required
                disabled={pending}
              />
            </label>
            <label className="grid gap-1.5 text-sm font-medium text-gray-700">
              Password
              <input
                className="min-h-10 rounded-xl border border-gray-200 bg-white px-3 text-gray-900 shadow-sm outline-none focus-visible:ring-2 focus-visible:ring-blue-500/40"
                type="password"
                autoComplete="current-password"
                value={password}
                onChange={(event) => setPassword(event.target.value)}
                maxLength={1_024}
                required
                disabled={pending}
              />
            </label>
            <div className="sm:col-span-2">
              <button className={buttonClass} type="submit" disabled={pending || !email.trim() || !password} aria-busy={pending || undefined}>
                {pending ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : <Link2 className="h-4 w-4" aria-hidden="true" />}
                {pending ? "Connecting…" : "Connect Placedon"}
              </button>
            </div>
          </form>
        )}

        {error && <p className="mt-3 text-sm text-red-700" role="alert">{error}</p>}
        {notice && <p className="mt-3 text-sm text-emerald-800" role="status">{notice}</p>}

        <div className="mt-4 border-t border-gray-100 pt-3 text-xs leading-5 text-gray-500">
          This connects your identity only. Legal questions, source selection and documents are not yet routed through this connection.
        </div>
      </div>
    </section>
  );
}
