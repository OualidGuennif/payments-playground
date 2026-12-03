// Spec: knowledge/components/adyen-agentic-commerce.md
"use client";
import Link from "next/link";
import { useCart } from "@/lib/client";
import { Icon } from "./ask/AskIcon";

const BAG = "M6 8h12l1 12H5L6 8Z M9 8V7a3 3 0 0 1 6 0v1";

export function CartLink() {
  const { count } = useCart();
  return (
    <Link
      href="/cart"
      className="icon-btn relative"
      aria-label={`Bag, ${count} item${count === 1 ? "" : "s"}`}
      title="Bag"
    >
      <Icon d={BAG} />
      {count > 0 ? (
        <span className="absolute top-1.5 right-1 grid h-4 min-w-4 place-items-center rounded-full bg-ink px-1 text-[10px] font-semibold tabular-nums leading-none text-paper">
          {count}
        </span>
      ) : null}
    </Link>
  );
}
