import { fireEvent, render, screen, within } from "@testing-library/react";
import { expect, it } from "vitest";
import { PortfolioAllocation } from "./PortfolioAllocation";

it("switches from account asset mix to priced equities without calling equities the whole account", () => {
  render(<PortfolioAllocation currency="USD" locale="en-US" assets={[{ assetClass: "equity", value: 300 }, { assetClass: "cash", value: 100 }]} holdings={[{ symbol: "ABC", value: 200 }, { symbol: "XYZ", value: 100 }]} />);
  expect(screen.getByRole("img", { name: /asset mix/i })).toHaveAccessibleName(/Equity 75%.*Cash 25%/);
  fireEvent.click(screen.getByRole("button", { name: "Stocks & ETFs" }));
  expect(screen.getByRole("img", { name: /stock allocation/i })).toHaveAccessibleName(/ABC 66.7%.*XYZ 33.3%/);
  fireEvent.click(screen.getByRole("button", { name: /ABC/ }));
  expect(within(screen.getByRole("status")).getByText(/ABC/)).toBeVisible();
});
