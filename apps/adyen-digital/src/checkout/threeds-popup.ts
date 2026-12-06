// Spec: knowledge/components/adyen-digital.md
// API only: the issuer's 3D Secure challenge in a popup over the page's own card form.
import type { Core } from "@adyen/adyen-web";
import { challengeWindowSize, staysInThreeDS } from "./flow-helpers.ts";

type Action = { type?: string; subtype?: string };
type ActionElement = { mount(node: HTMLElement): unknown; unmount(): void };
type DetailsActions = { resolve(result: unknown): void; reject(reason?: unknown): void };
type DetailsHandler = (state: unknown, element: unknown, actions: DetailsActions) => void;
type ErrorHandler = (error: unknown, element?: unknown) => void;
/** What this module reads of a mounted Adyen Web component. */
type ActionHost = {
  props: Record<string, unknown>;
  handleAction(action: Action, props?: Record<string, unknown>): unknown;
  unmount(): void;
};

const POPUP_MARKUP = `
  <div class="threeds-modal__card keep-light" tabindex="-1">
    <div class="threeds-modal__mount" data-role="challenge"></div>
    <p class="threeds-modal__status" role="status">
      <span class="threeds-modal__spinner" aria-hidden="true"></span>
      Confirming with your bank…
    </p>
  </div>`;

/**
 * Adyen Web's own handleAction unmounts the component and draws the action in its place, so the
 * issuer's page pushed the card form away (owner, 2026-12-05). Here a threeDS2 action is created
 * the way handleAction creates it, with the form's props, and mounted outside the form: the
 * invisible device fingerprint in a hidden holder, the challenge in a modal on the body. The form
 * stays mounted under it. Every other action keeps Adyen Web's behaviour.
 */
export function threeDSInPopup(checkout: Core, component: unknown): void {
  const host = component as ActionHost;
  const handleAction = host.handleAction.bind(host);
  const unmount = host.unmount.bind(host);

  const modal = document.createElement("div");
  // The card is `keep-light`: the issuer's page has dark text and no background of its own,
  // whatever the theme.
  modal.className = "threeds-modal";
  modal.setAttribute("role", "dialog");
  modal.setAttribute("aria-modal", "true");
  modal.setAttribute("aria-label", "Card authentication");
  modal.hidden = true;
  modal.innerHTML = POPUP_MARKUP;
  const holder = document.createElement("div");
  holder.className = "threeds-holder";
  holder.setAttribute("aria-hidden", "true");
  const card = modal.querySelector<HTMLElement>(".threeds-modal__card");
  const challengeNode = modal.querySelector<HTMLElement>('[data-role="challenge"]');
  let current: ActionElement | null = null;

  const close = () => {
    current?.unmount();
    current = null;
    modal.hidden = true;
    document.documentElement.classList.remove("threeds-open", "threeds-full");
  };
  const show = (state: "challenge" | "confirming") => {
    modal.dataset.state = state;
    modal.hidden = false;
    // No close button: the issuer's page has its own way out, and a challenge left half-way
    // leaves the payment undecided. The page under it does not scroll meanwhile.
    document.documentElement.classList.add("threeds-open");
  };

  const details = host.props.onAdditionalDetails as DetailsHandler | undefined;
  const onError = host.props.onError as ErrorHandler | undefined;
  const options = {
    elementRef: component,
    // The challenge has just posted back and removed itself: say so until the server answers.
    ...(details
      ? {
          onAdditionalDetails: (state: unknown, element: unknown, actions: DetailsActions) => {
            if (!modal.hidden) show("confirming");
            details(state, element, {
              resolve: (result) => {
                if (!staysInThreeDS(result)) close();
                actions.resolve(result);
              },
              reject: (reason) => {
                close();
                actions.reject(reason);
              },
            });
          },
        }
      : {}),
    // Without the details of a 3DS step nothing more arrives: never leave the page covered.
    onError: (error: unknown, element?: unknown) => {
      close();
      onError?.(error, element);
    },
  };

  host.handleAction = (action, props = {}) => {
    if (action?.type !== "threeDS2") {
      close();
      return handleAction(action, props);
    }
    const size = challengeWindowSize(window.innerWidth, window.innerHeight);
    const element = checkout.createFromAction(
      action as never,
      { ...host.props, ...props, ...options, challengeWindowSize: size } as never,
    ) as ActionElement | null;
    if (!element) return null;
    current?.unmount();
    current = element;
    if (!modal.isConnected) document.body.append(holder, modal);
    // Only the device fingerprint draws nothing; anything else is the issuer's page.
    if (action.subtype === "fingerprint" || !challengeNode) return element.mount(holder);
    modal.dataset.size = size;
    show("challenge");
    // A full-screen challenge: the page under it turns into the issuer's white page too. iOS
    // Safari showed the dark page between the popup and the keyboard (owner, 2026-12-06).
    document.documentElement.classList.toggle("threeds-full", size === "05");
    const mounted = element.mount(challengeNode);
    card?.focus();
    return mounted;
  };
  host.unmount = () => {
    close();
    modal.remove();
    holder.remove();
    unmount();
  };
}
