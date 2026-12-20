/* Test support: a minimal stand-in for `userEvent.setup()` (the package is not installed).
   Async like userEvent, built on fireEvent, which is fake-timer friendly. Enough for clicks
   and typing into a controlled text input. */
import { act, fireEvent } from "@testing-library/react";

export function setupUser() {
  return {
    click: async (el: Element) => {
      await act(async () => {
        fireEvent.click(el);
      });
    },
    type: async (el: Element, text: string) => {
      const input = el as HTMLInputElement;
      await act(async () => {
        fireEvent.change(input, { target: { value: input.value + text } });
      });
    },
    clear: async (el: Element) => {
      await act(async () => {
        fireEvent.change(el, { target: { value: "" } });
      });
    },
  };
}
