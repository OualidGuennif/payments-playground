"use client";
// Spec: knowledge/components/adyen-digital.md
// The header's like (ADR-037): a heart and the count, one like per browser session and no unlike.
// The count shows a neutral mark until the server has answered, never a made-up 0. The first like
// turns the heart green; unless the reader asked for reduced motion, the heart pops and small green
// hearts burst out of it, then fall to the bottom of the window and are removed (GSAP, transforms
// and opacity only).
import { readCookie } from "@suite/ui/client.ts";
import { useEffect, useRef, useState } from "react";
import { gsap, MOTION_OK } from "../lib/gsap.ts";

type Likes = { count: number; liked: boolean };

const HEART =
  "M12 20.5s-7.5-4.6-9.3-9.2C1.4 8 3.4 4.5 7 4.5c2 0 3.4 1.1 5 3 1.6-1.9 3-3 5-3 3.6 0 5.6 3.5 4.3 6.8-1.8 4.6-9.3 9.2-9.3 9.2z";
const SVG = "http://www.w3.org/2000/svg";
const PARTICLES = 22;

const likesLabel = (count: number) => `${count} ${count === 1 ? "like" : "likes"}`;

function heartNode(): SVGSVGElement {
  const svg = document.createElementNS(SVG, "svg");
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("class", "like-burst__heart");
  svg.setAttribute("aria-hidden", "true");
  const path = document.createElementNS(SVG, "path");
  path.setAttribute("d", HEART);
  svg.append(path);
  return svg;
}

/** The burst: hearts thrown out around the button, then falling past the bottom of the window. */
function celebrate(button: HTMLElement, heart: SVGElement | null): void {
  const media = gsap.matchMedia();
  media.add(MOTION_OK, () => {
    if (heart)
      gsap.fromTo(heart, { scale: 0.55 }, { scale: 1, duration: 0.55, ease: "back.out(3)" });
    const box = button.getBoundingClientRect();
    const originX = box.left + box.width / 2;
    const originY = box.top + box.height / 2;
    const layer = document.createElement("div");
    layer.className = "like-burst";
    layer.setAttribute("aria-hidden", "true");
    document.body.append(layer);
    const timeline = gsap.timeline({ onComplete: () => media.revert() });
    for (let i = 0; i < PARTICLES; i += 1) {
      const node = heartNode();
      layer.append(node);
      // All around the button, a little more upward than down, as a burst reads.
      const angle = (i / PARTICLES) * Math.PI * 2 + gsap.utils.random(-0.25, 0.25);
      const reach = gsap.utils.random(46, 120);
      const burstX = originX + Math.cos(angle) * reach;
      const burstY = originY + Math.sin(angle) * reach * 0.8 - gsap.utils.random(10, 40);
      const scale = gsap.utils.random(0.55, 1.15);
      gsap.set(node, { x: originX - 8, y: originY - 8, scale: 0.2, opacity: 0 });
      const fall = gsap.utils.random(1.5, 2.4);
      timeline
        .to(
          node,
          {
            x: burstX - 8,
            y: burstY - 8,
            scale,
            opacity: 1,
            rotation: gsap.utils.random(-50, 50),
            duration: gsap.utils.random(0.35, 0.55),
            ease: "power2.out",
          },
          i * 0.01,
        )
        .to(
          node,
          {
            y: window.innerHeight + 40,
            x: `+=${gsap.utils.random(-70, 70)}`,
            rotation: `+=${gsap.utils.random(-220, 220)}`,
            duration: fall,
            ease: "power1.in",
          },
          ">-0.05",
        )
        .to(node, { opacity: 0, duration: fall * 0.35, ease: "power1.in" }, `<${fall * 0.65}`);
    }
    return () => {
      timeline.kill();
      layer.remove();
    };
  });
}

export function LikeButton() {
  const button = useRef<HTMLButtonElement>(null);
  const heart = useRef<SVGSVGElement>(null);
  const [likes, setLikes] = useState<Likes>();
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");

  useEffect(() => {
    let live = true;
    fetch("/api/digital/likes", { credentials: "same-origin", cache: "no-store" })
      .then((response) => (response.ok ? (response.json() as Promise<Likes>) : undefined))
      .then((answer) => {
        if (live && answer && typeof answer.count === "number") setLikes(answer);
      })
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, []);

  const like = async () => {
    if (!likes || likes.liked || busy) return;
    const token = readCookie("adyen_csrf");
    if (!token) return;
    const before = likes;
    setBusy(true);
    setLikes({ count: before.count + 1, liked: true });
    if (button.current) celebrate(button.current, heart.current);
    try {
      const response = await fetch("/api/digital/likes", {
        method: "POST",
        headers: { "X-CSRF-Token": token },
        credentials: "same-origin",
      });
      const answer = (await response.json().catch(() => ({}))) as Partial<Likes> & {
        error?: string;
      };
      if (typeof answer.count === "number" && typeof answer.liked === "boolean")
        setLikes({ count: answer.count, liked: answer.liked });
      else setLikes(before);
      setMessage(
        response.ok ? "Thank you for the like." : (answer.error ?? "The like was not counted."),
      );
    } catch {
      setLikes(before);
      setMessage("The like was not counted. Try again in a moment.");
    } finally {
      setBusy(false);
    }
  };

  const liked = likes?.liked ?? false;
  return (
    <>
      <button
        ref={button}
        type="button"
        className={
          liked ? "shell-dock__action like-button is-liked" : "shell-dock__action like-button"
        }
        aria-pressed={liked}
        aria-label={
          likes
            ? `${liked ? "You like this playground" : "Like this playground"}, ${likesLabel(likes.count)}`
            : "Like this playground"
        }
        aria-busy={!likes || busy}
        onClick={() => void like()}
      >
        <svg
          ref={heart}
          className="like-button__heart"
          viewBox="0 0 24 24"
          width="18"
          height="18"
          aria-hidden="true"
        >
          <path d={HEART} />
        </svg>
        <span className="like-button__count" aria-hidden="true">
          {likes ? likes.count : "–"}
        </span>
      </button>
      <span className="like-button__status" role="status">
        {message}
      </span>
    </>
  );
}
