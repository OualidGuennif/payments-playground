// Spec: knowledge/components/adyen-agentic-commerce.md
// The Docs in plain words, for a reader who is not an engineer: what each flow is for, said
// before its diagram, and what to keep from it, said after. The steps themselves stay in
// content.ts; this file only frames them.

export type Plain = { plain: string[]; remember: string[] };

export const OVERVIEW_PLAIN: Plain = {
  plain: [
    "Atelier Velune is a demo store on Adyen TEST: the products are fictional and no real money moves. You can buy here in five ways, and each page of these docs follows one of them from the first click or message to the paid order.",
    "Two things hold in all five. The store prices the order, whoever fills the bag. And the payment goes to Adyen: an assistant can hand you a payment page or charge a card you saved, inside a budget you set.",
  ],
  remember: [
    "No assistant, the store's own or an outside one, sees a card number, a password or a code.",
    "An order exists once Adyen says the payment went through, in its answer or in a signed webhook.",
    "Every message on these pages shows up in the Back Office log, so you can watch a real purchase happen.",
  ],
};

export const HOW_TO_READ =
  "Each column is one party. Each arrow is one message, read from top to bottom, and a dashed arrow is an answer. Next and Back walk through the messages one at a time; the same steps are written out under the diagram.";

export const PLAIN: Record<string, Plain> = {
  store: {
    plain: [
      "This is the shop as you know it from any online store. You look at products, put some in a bag, say who you are and where the parcel goes, and pay.",
      "The payment form on the checkout page is Adyen's. It sends your card to Adyen directly, and Adyen tells the store whether the payment went through. Everything runs on Adyen's TEST platform, with test cards.",
    ],
    remember: [
      "You can buy as a guest. An account adds a kept bag, your orders and saved cards.",
      "Your card number goes to Adyen and never to the store.",
      "A declined card ends that attempt only. The checkout stays open, so you can try again.",
    ],
  },
  lune: {
    plain: [
      "Lune is the shop assistant of this store, in a chat panel beside the pages. You ask for what you want in your own words, it shows pieces in a small carousel, and you tap or ask to fill the bag.",
      "Every message is checked before and after the model answers, so Lune stays on the subject of the shop. To pay, you go to the checkout page, use Apple Pay, Google Pay or PayPal in the chat, or let Lune charge a card you saved, up to a budget you choose.",
    ],
    remember: [
      "There is one bag per browser. The chat and the site fill the same one.",
      "Lune uses the tools any outside assistant gets, with the same checks.",
      "Lune pays only with a card you saved, inside the budget you set, after you connected it.",
    ],
  },
  webmcp: {
    plain: [
      'WebMCP is for an assistant built into your browser, one that sees the page you are on. The page hands it tools that do the same things as the buttons you see, which suits a request like "add the shirt in M to my bag" while you browse, and that can take you through the checkout in the conversation up to the payment page. Your browser needs WebMCP switched on; the check further down says whether it is.',
    ],
    remember: [
      "The tools do only what the page's own buttons do.",
      "Nothing here signs you in or spends money: you sign in on the store's page and pay yourself on Adyen's page.",
    ],
  },
  mcp: {
    plain: [
      "MCP is a plug standard. Any assistant that speaks it, ChatGPT or Claude for example, can connect to any server that offers tools, the way any USB device fits any USB port. This store offers 25 tools: search the catalogue, build a cart, check out step by step in the conversation, read an order.",
      "The assistant connects and shops as a guest. It asks you a few questions in the chat (guest or account, your contact, the delivery), tells you the total, and gives you a link to Adyen's payment page. The store points to its sign-in page only when you ask for something that is yours, such as an order or paying with your saved card.",
      "Code Mode is the same server for assistants that prefer to write a short program. The program does several steps in one go and returns only its result.",
    ],
    remember: [
      "A guest never sees an order or a saved card.",
      "You pay on Adyen's page from a link. A signed-in assistant can instead charge your saved card, inside the budget you set.",
      "Over the budget, the assistant gets a link for you to pay yourself or to raise its budget.",
      "Code in Code Mode can do nothing the assistant could not do one call at a time, and it cannot pay.",
    ],
  },
  poppy: {
    plain: [
      "When someone rings your doorbell saying they come from your bank, you want proof. Poppy gives a store that proof about an AI agent: the agent has its own web address, publishes its public keys there, and signs its requests with a private key only it holds.",
      "Poppy also covers permission. The agent cannot shop on your account until you sign in on this store's own page, read what it asks for, choose a budget and press Allow.",
      "On this site Poppy is for agents that have their own identity: the store's chat Lune, Code Mode, and any agent you build. ChatGPT connects without it.",
    ],
    remember: [
      "The store checks the agent's identity at every sign-in, so nobody can borrow its name.",
      "You type your password on the store's page; the agent never gets it.",
      "Each connected agent appears on your account page, where you can disconnect it at any time.",
    ],
  },
};
