// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";
import ConfirmSubmit from "../apps/admin/components/confirm-submit";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
it("opens an explicit target-specific dialog, cancels safely and submits only after confirmation", async () => {
  // Native dialog top-layer/focus trapping still require a real browser check.
  const proto = HTMLDialogElement.prototype;
  const originalShow = Object.getOwnPropertyDescriptor(proto, "showModal");
  const originalClose = Object.getOwnPropertyDescriptor(proto, "close");
  Object.defineProperty(proto, "showModal", { configurable: true, value: function (this: HTMLDialogElement) { this.open = true; } });
  Object.defineProperty(proto, "close", { configurable: true, value: function (this: HTMLDialogElement) { this.open = false; } });
  const el = document.createElement("div");
  document.body.append(el);
  const root = createRoot(el);
  const submitted = vi.fn();
  try {
    await act(async () => root.render(<form onSubmit={(event) => {
      event.preventDefault();
      const submitter = (event.nativeEvent as SubmitEvent).submitter as HTMLButtonElement;
      submitted(submitter.name, submitter.value);
    }}>
      <input name="confirm_email" type="hidden" value="member@example.invalid" />
      <ConfirmSubmit name="confirmed" value="yes" confirmLabel="Delete account permanently" message="Delete Member (member@example.invalid)? This cannot be undone.">Delete member</ConfirmSubmit>
    </form>));
    const trigger = el.querySelector<HTMLButtonElement>('button[aria-haspopup="dialog"]')!;
    const dialog = el.querySelector<HTMLDialogElement>("dialog")!;
    expect(el.querySelector('input[type="email"]')).toBeNull();
    await act(async () => trigger.click());
    expect(dialog.open).toBe(true);
    expect(dialog.textContent).toContain("member@example.invalid");
    expect(submitted).not.toHaveBeenCalled();
    await act(async () => Array.from(dialog.querySelectorAll("button")).find((b) => b.textContent === "Cancel")!.click());
    expect(dialog.open).toBe(false);
    expect(submitted).not.toHaveBeenCalled();
    await act(async () => trigger.click());
    await act(async () => Array.from(dialog.querySelectorAll("button")).find((b) => b.textContent === "Delete account permanently")!.click());
    expect(submitted).toHaveBeenCalledExactlyOnceWith("confirmed", "yes");
    expect(dialog.open).toBe(false);
  } finally {
    await act(async () => root.unmount());
    el.remove();
    if (originalShow) Object.defineProperty(proto, "showModal", originalShow); else Reflect.deleteProperty(proto, "showModal");
    if (originalClose) Object.defineProperty(proto, "close", originalClose); else Reflect.deleteProperty(proto, "close");
  }
});
