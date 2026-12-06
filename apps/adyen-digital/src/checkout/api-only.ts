// Spec: knowledge/components/adyen-digital.md
// API only: this page's own card form, with Adyen-hosted Secure Fields for the card data.
import { type Core, CustomCard } from "@adyen/adyen-web";
import type { MountedComponent } from "./client.ts";
import {
  CUSTOM_CARD_MARKUP,
  CUSTOM_CARD_PLACEHOLDERS,
  customCardStyles,
  fieldErrorWords,
  singleFlight,
} from "./flow-helpers.ts";
import { threeDSInPopup } from "./threeds-popup.ts";

type FormState = { errors?: Record<string, unknown>; valid?: Record<string, boolean> };
type PayActions = { resolve(result?: unknown): void; reject(reason?: unknown): void };
type PayHandler = (state: unknown, element: unknown, actions: PayActions) => void;
type ErrorHandler = (error: unknown, element?: unknown) => void;

/**
 * Bring-your-own-UI: this markup is ours, only the three data-cse spans
 * become Adyen-hosted Secure Fields iframes when CustomCard.mount() scans
 * this container. No prebuilt Card component involved. The wrappers show what
 * Adyen Web reports of each field: focus, valid, its error, the card's network.
 */
export function mountCustomCard(
  checkout: Core,
  host: HTMLElement,
  options: { amountText: string },
): { component: MountedComponent; holderName: HTMLInputElement | null } {
  host.innerHTML = CUSTOM_CARD_MARKUP;
  const form = host.querySelector<HTMLElement>(".card-form");
  const statusEl = host.querySelector<HTMLElement>('[data-role="status"]');
  const submitBtn = host.querySelector<HTMLButtonElement>('[data-role="submit"]');
  const submitLabel = host.querySelector<HTMLElement>('[data-role="submit-label"]');
  const brandEl = host.querySelector<HTMLImageElement>('[data-role="brand"]');
  const holderName = host.querySelector<HTMLInputElement>("#customCardHolderName");
  const fieldOf = (type: string) => host.querySelector<HTMLElement>(`[data-field="${type}"]`);
  const flag = (element: HTMLElement | null, name: string, on: boolean) => {
    if (!element) return;
    if (on) element.dataset[name] = "true";
    else delete element.dataset[name];
  };
  const showError = (type: string, error: unknown) => {
    const field = fieldOf(type);
    const words = fieldErrorWords(error);
    flag(field, "invalid", Boolean(words));
    const line = field?.querySelector<HTMLElement>('[data-role="error"]');
    if (line) line.textContent = words;
  };
  // The page's own handlers, set on the checkout: the form wraps them to keep one payment at a
  // time. Adyen Web starts a payment on every submit() and this form stays up during 3D Secure.
  const core = checkout.options as {
    onSubmit?: PayHandler;
    onAdditionalDetails?: PayHandler;
    onError?: ErrorHandler;
  };
  const flight = singleFlight();
  const payLabel = `Pay ${options.amountText}`;
  const setPaying = (on: boolean) => {
    if (submitBtn) {
      submitBtn.disabled = on;
      submitBtn.setAttribute("aria-busy", String(on));
    }
    if (submitLabel) submitLabel.textContent = on ? "Processing…" : payLabel;
  };
  // The payment did not start or its 3D Secure step failed: the form takes another try. An
  // answered payment never comes back here, the page replaces the form with its result.
  const release = () => {
    flight.end();
    setPaying(false);
  };
  const releasing = (actions: PayActions): PayActions => ({
    resolve: actions.resolve,
    reject: (reason) => {
      release();
      actions.reject(reason);
    },
  });
  const component = new CustomCard(checkout, {
    type: "card",
    // Every submit passes here, whatever started it: a second one stops before any request.
    onSubmit: (state: unknown, element: unknown, actions: PayActions) => {
      if (!flight.start()) return;
      setPaying(true);
      core.onSubmit?.(state, element, releasing(actions));
    },
    onAdditionalDetails: (state: unknown, element: unknown, actions: PayActions) => {
      core.onAdditionalDetails?.(state, element, releasing(actions));
    },
    onError: (error: unknown, element?: unknown) => {
      release();
      core.onError?.(error, element);
    },
    autoFocus: true,
    styles: customCardStyles(host),
    placeholders: CUSTOM_CARD_PLACEHOLDERS,
    onLoad: () => {
      if (statusEl) statusEl.textContent = "Loading secure fields…";
    },
    onConfigSuccess: () => {
      if (form) form.dataset.state = "ready";
      if (statusEl) statusEl.textContent = "";
      if (submitBtn) submitBtn.disabled = false;
    },
    onBrand: (event: { brand?: string; brandImageUrl?: string }) => {
      if (!brandEl) return;
      // "card" is Adyen Web's word for no network recognised yet.
      const known = Boolean(event?.brandImageUrl) && event?.brand !== "card";
      brandEl.hidden = !known;
      if (known && event.brandImageUrl) brandEl.src = event.brandImageUrl;
      brandEl.alt = known && event.brand ? event.brand.toUpperCase() : "";
    },
    onFocus: (event: { fieldType?: string; focus?: boolean }) => {
      if (event?.fieldType) flag(fieldOf(event.fieldType), "focus", Boolean(event.focus));
    },
    onChange: (state: FormState) => {
      for (const [type, error] of Object.entries(state?.errors ?? {})) showError(type, error);
      const valid = state?.valid ?? {};
      for (const [type, isValid] of Object.entries(valid)) flag(fieldOf(type), "valid", isValid);
      // One date field, which Adyen Web reports as a month and a year.
      flag(
        fieldOf("encryptedExpiryDate"),
        "valid",
        Boolean(valid.encryptedExpiryMonth && valid.encryptedExpiryYear),
      );
    },
    onValidationError: (errors: Array<{ fieldType?: string }>) => {
      for (const error of errors ?? []) if (error.fieldType) showError(error.fieldType, error);
    },
  } as never);
  threeDSInPopup(checkout, component);
  if (submitLabel) submitLabel.textContent = payLabel;
  submitBtn?.addEventListener("click", () => {
    if (flight.busy) return;
    if (!component.isValid) return component.showValidation();
    // Disabled at once: on a phone nothing else shows that the tap was taken.
    setPaying(true);
    component.submit();
  });
  // A click on a field's label or padding lands in its Secure Field.
  for (const field of host.querySelectorAll<HTMLElement>("[data-field]")) {
    field.addEventListener("click", () => component.setFocusOn(field.dataset.field));
  }
  component.mount(host);
  return { component: component as MountedComponent, holderName };
}
