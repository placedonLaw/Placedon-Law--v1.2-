import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PlacedonConnectionPanel } from "./PlacedonConnectionPanel";

const { connect, disconnect, getConnection, getGatewayStatus } = vi.hoisted(() => ({
  connect: vi.fn(),
  disconnect: vi.fn(),
  getConnection: vi.fn(),
  getGatewayStatus: vi.fn(),
}));

vi.mock("@/app/lib/placedonConnection", () => ({
  connectPlacedon: connect,
  disconnectPlacedon: disconnect,
  getPlacedonConnection: getConnection,
  getPlacedonGatewayStatus: getGatewayStatus,
}));

describe("PlacedonConnectionPanel", () => {
  beforeEach(() => {
    connect.mockReset();
    disconnect.mockReset();
    getConnection.mockReset();
    getGatewayStatus.mockReset();
    getGatewayStatus.mockResolvedValue({ configured: true, mode: "user_session" });
    getConnection.mockResolvedValue({ connected: false });
  });

  afterEach(() => cleanup());

  it("shows server setup guidance when the Placedon endpoint is not configured", async () => {
    getGatewayStatus.mockResolvedValue({
      configured: false,
      mode: "not_configured",
      detail: "Endpoint missing",
    });
    render(<PlacedonConnectionPanel />);

    expect(await screen.findByText(/Placedon is not configured for this server/)).toBeInTheDocument();
    expect(screen.queryByLabelText("Password")).not.toBeInTheDocument();
  });

  it("connects with the signed-in user's entered credentials and clears the password", async () => {
    connect.mockResolvedValue({ connected: true, email: "lawyer@example.test", expiresAt: "2099-01-01T00:00:00Z" });
    render(<PlacedonConnectionPanel />);
    await screen.findByLabelText("Placedon email");

    fireEvent.change(screen.getByLabelText("Placedon email"), { target: { value: "lawyer@example.test" } });
    fireEvent.change(screen.getByLabelText("Password"), { target: { value: "secret-password" } });
    fireEvent.click(screen.getByRole("button", { name: "Connect Placedon" }));

    await waitFor(() => expect(connect).toHaveBeenCalledWith("lawyer@example.test", "secret-password"));
    expect(await screen.findByText("Connected as lawyer@example.test")).toBeInTheDocument();
    expect(screen.queryByLabelText("Password")).not.toBeInTheDocument();
    expect(screen.queryByText(/tenant-from-login|actor-from-login|Bearer /i)).not.toBeInTheDocument();
    expect(screen.getByText(/Legal questions, source selection and documents are not yet routed/)).toBeInTheDocument();
  });

  it("clears the password and gives a safe error when connection fails", async () => {
    connect.mockRejectedValue(new Error("Placedon could not verify this connection. Check the credentials and service availability, then try again."));
    render(<PlacedonConnectionPanel />);
    await screen.findByLabelText("Password");
    fireEvent.change(screen.getByLabelText("Placedon email"), { target: { value: "lawyer@example.test" } });
    fireEvent.change(screen.getByLabelText("Password"), { target: { value: "wrong-password" } });
    fireEvent.click(screen.getByRole("button", { name: "Connect Placedon" }));

    expect(await screen.findByRole("alert")).toHaveTextContent("Placedon could not verify this connection");
    expect(screen.getByLabelText("Password")).toHaveValue("");
  });

  it("removes local access and tells the user when remote revocation is unconfirmed", async () => {
    getConnection.mockResolvedValue({ connected: true, email: "lawyer@example.test", expiresAt: "2099-01-01T00:00:00Z" });
    disconnect.mockResolvedValue({
      disconnected: true,
      upstreamRevoked: false,
      detail: "Placedon logout was unavailable",
    });
    render(<PlacedonConnectionPanel />);
    fireEvent.click(await screen.findByRole("button", { name: "Disconnect" }));

    expect(await screen.findByText(/Disconnected in Mike\. Placedon could not confirm logout/)).toBeInTheDocument();
    expect(disconnect).toHaveBeenCalledOnce();
    expect(screen.queryByText("Connected as lawyer@example.test")).not.toBeInTheDocument();
  });
});
