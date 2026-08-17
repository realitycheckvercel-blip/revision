"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import { storage } from "@/lib/storage/local";
import { dueCount } from "@/lib/stats";

const LINKS = [
  { href: "/", label: "Morning" },
  { href: "/ask", label: "Ask" },
  { href: "/tonight", label: "Tonight" },
  { href: "/knowledge", label: "Know" },
  { href: "/timeline", label: "Timeline" },
];

export default function Nav() {
  const path = usePathname();
  // Read after mount — localStorage is not available during server render.
  const [due, setDue] = useState<number | null>(null);

  useEffect(() => {
    setDue(dueCount(storage.getItems()));
  }, [path]);

  return (
    <header className="header">
      <div className="header-inner">
        <Link href="/" className="brand" aria-label="Revison home">
          <span className="mark" aria-hidden="true">
            <i />
            <i />
            <i />
          </span>
          revison
        </Link>

        <nav className="tabs">
          {LINKS.map((l) => (
            <Link key={l.href} href={l.href} className={path === l.href ? "active" : ""}>
              {l.label}
            </Link>
          ))}
        </nav>

        <div className="header-end">
          {due !== null && due > 0 && (
            <Link href="/" className="badge" title={`${due} concepts due for review`}>
              <span className="badge-dot" />
              {due} due
            </Link>
          )}
          <Link
            href="/settings"
            className={`icon-link ${path === "/settings" ? "active" : ""}`}
            aria-label="Settings"
            title="Settings"
          >
            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" aria-hidden="true">
              <circle cx="12" cy="12" r="3.2" stroke="currentColor" strokeWidth="1.7" />
              <path
                d="M19.4 15a1.6 1.6 0 0 0 .32 1.77l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.6 1.6 0 0 0-1.77-.32 1.6 1.6 0 0 0-1 1.47V21a2 2 0 1 1-4 0v-.1A1.6 1.6 0 0 0 9.1 19.4a1.6 1.6 0 0 0-1.77.32l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.6 1.6 0 0 0 .32-1.77 1.6 1.6 0 0 0-1.47-1H3a2 2 0 1 1 0-4h.1a1.6 1.6 0 0 0 1.47-1.09 1.6 1.6 0 0 0-.32-1.77l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.6 1.6 0 0 0 1.77.32H9a1.6 1.6 0 0 0 1-1.47V3a2 2 0 1 1 4 0v.1a1.6 1.6 0 0 0 1 1.47 1.6 1.6 0 0 0 1.77-.32l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.6 1.6 0 0 0-.32 1.77V9a1.6 1.6 0 0 0 1.47 1H21a2 2 0 1 1 0 4h-.1a1.6 1.6 0 0 0-1.47 1z"
                stroke="currentColor"
                strokeWidth="1.5"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </svg>
          </Link>
        </div>
      </div>
    </header>
  );
}
