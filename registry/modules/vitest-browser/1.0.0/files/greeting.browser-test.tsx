import { expect, test } from "vitest";
import { render } from "vitest-browser-react";
import { page, userEvent } from "vitest/browser";

test("the keyboard reaches the button", async () => {
  await render(<button type="button">Save</button>);
  await userEvent.keyboard("{Tab}");
  await expect.element(page.getByRole("button", { name: "Save" })).toHaveFocus();
});
