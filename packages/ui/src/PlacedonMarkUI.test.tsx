import { render, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { PlacedonMarkUI } from "./PlacedonMarkUI";

afterEach(() => {
    document.documentElement.classList.remove("dark");
});

describe("PlacedonMarkUI", () => {
    it("renders the Placedon mark on a dark tile in light mode", () => {
        const { container } = render(<PlacedonMarkUI />);
        const tile = container.querySelector("span[aria-hidden='true']");
        const path = container.querySelector("svg path");

        expect(tile).toHaveStyle({ backgroundColor: "rgb(10, 10, 10)" });
        expect(path).toHaveAttribute("fill", "#ffffff");
        expect(container.querySelector("svg")).toHaveAttribute("viewBox", "0 0 100 100");
    });

    it("adapts its monochrome mark to dark mode", async () => {
        const { container } = render(<PlacedonMarkUI />);
        document.documentElement.classList.add("dark");

        await waitFor(() => expect(container.querySelector("span")).toHaveStyle({ backgroundColor: "rgb(255, 255, 255)" }));
        expect(container.querySelector("svg path")).toHaveAttribute("fill", "#0a0a0a");
    });

    it("preserves distinct running, completed, failed and delegated states", () => {
        const { container, rerender } = render(<PlacedonMarkUI spin />);
        const tile = container.querySelector("span")!;
        expect(tile.className).toContain("animate-[spin_3s_linear_infinite]");

        rerender(<PlacedonMarkUI done />);
        expect(tile).toHaveStyle({ backgroundColor: "rgb(34, 197, 94)" });
        rerender(<PlacedonMarkUI error />);
        expect(tile).toHaveStyle({ backgroundColor: "rgb(239, 68, 68)" });
        rerender(<PlacedonMarkUI tint="violet" />);
        expect(tile).toHaveStyle({ backgroundColor: "rgb(139, 92, 246)" });
    });
});
