"use client";

import { useCallback, useEffect, useRef, useState } from "react";

/**
 * Keeps the profile draft review form safe on a phone:
 * - autosaves every answer, correction and tick to this device as you type,
 *   and restores them if the page reloads (server error redirect, Android
 *   killing the app in the background, an accidental refresh);
 * - Approve stays disabled until every section is ticked, and Update draft
 *   won't submit an empty form, so neither can bounce off the server and
 *   wipe what you typed.
 * Storage failures (private mode, blocked storage) are ignored: the form
 * still works, it just isn't autosaved.
 */
type Snapshot = { text: Record<string, string>; ticks: string[] };

const PREFIX = "jobpilot:draft:";

function read(key: string): Snapshot | null {
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as Snapshot) : null;
  } catch {
    return null;
  }
}

function write(key: string, snap: Snapshot) {
  try {
    localStorage.setItem(key, JSON.stringify(snap));
  } catch {
    /* storage unavailable: carry on without autosave */
  }
}

/** Drops autosaves for older drafts so they don't pile up. */
function pruneOthers(keep: string) {
  try {
    for (let i = localStorage.length - 1; i >= 0; i--) {
      const k = localStorage.key(i);
      if (k?.startsWith(PREFIX) && k !== keep) localStorage.removeItem(k);
    }
  } catch {
    /* ignore */
  }
}

export function DraftFormGuard({
  formId,
  versionId,
  version,
  totalSections,
}: {
  formId: string;
  versionId: string;
  version: number;
  totalSections: number;
}) {
  const key = `${PREFIX}${versionId}`;
  const [ticked, setTicked] = useState(0);
  const [hasText, setHasText] = useState(false);
  const [saved, setSaved] = useState<"restored" | "saved" | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const formRef = useRef<HTMLFormElement | null>(null);

  const snapshot = useCallback((form: HTMLFormElement): Snapshot => {
    const text: Record<string, string> = {};
    for (const el of Array.from(form.querySelectorAll("textarea"))) {
      if (el.name && el.value) text[el.name] = el.value;
    }
    const ticks = Array.from(
      form.querySelectorAll<HTMLInputElement>('input[type="checkbox"][name="approve"]:checked'),
    ).map((c) => c.value);
    return { text, ticks };
  }, []);

  const recount = useCallback(
    (form: HTMLFormElement) => {
      const s = snapshot(form);
      setTicked(s.ticks.length);
      setHasText(Object.values(s.text).some((v) => v.trim()));
      return s;
    },
    [snapshot],
  );

  useEffect(() => {
    const form = document.getElementById(formId) as HTMLFormElement | null;
    if (!form) return;
    formRef.current = form;
    pruneOthers(key);

    // Restore anything saved on this device for this draft (next frame, after
    // the server-rendered form is in place).
    const raf = requestAnimationFrame(() => {
      const prev = read(key);
      if (prev) {
        for (const el of Array.from(form.querySelectorAll("textarea"))) {
          const v = prev.text[el.name];
          if (v && !el.value) {
            el.value = v;
            // Open the "Correct this" panel so restored corrections are visible.
            el.closest("details")?.setAttribute("open", "");
          }
        }
        for (const c of Array.from(
          form.querySelectorAll<HTMLInputElement>('input[type="checkbox"][name="approve"]'),
        )) {
          if (prev.ticks.includes(c.value)) c.checked = true;
        }
        if (Object.keys(prev.text).length || prev.ticks.length) setSaved("restored");
      }
      recount(form);
    });

    let timer: ReturnType<typeof setTimeout> | undefined;
    const onEdit = () => {
      const s = recount(form);
      setMessage(null);
      clearTimeout(timer);
      timer = setTimeout(() => {
        write(key, s);
        setSaved("saved");
      }, 300);
    };
    // Save immediately when the app is backgrounded (Android may kill it).
    const onHide = () => {
      if (document.visibilityState === "hidden") write(key, snapshot(form));
    };
    form.addEventListener("input", onEdit);
    form.addEventListener("change", onEdit);
    document.addEventListener("visibilitychange", onHide);
    window.addEventListener("pagehide", onHide);
    return () => {
      cancelAnimationFrame(raf);
      clearTimeout(timer);
      write(key, snapshot(form));
      form.removeEventListener("input", onEdit);
      form.removeEventListener("change", onEdit);
      document.removeEventListener("visibilitychange", onHide);
      window.removeEventListener("pagehide", onHide);
    };
  }, [formId, key, recount, snapshot]);

  const allTicked = ticked >= totalSections;

  const scrollToFirstUnticked = () => {
    const first = formRef.current?.querySelector<HTMLInputElement>(
      'input[type="checkbox"][name="approve"]:not(:checked)',
    );
    first?.scrollIntoView({ behavior: "smooth", block: "center" });
  };

  return (
    <div className="sticky-actions">
      {message ? (
        <p className="guard-message small" role="alert">
          {message}
        </p>
      ) : saved ? (
        <p className="guard-status muted small" aria-live="polite">
          {saved === "restored" ? "Restored your unsent answers" : "Saved on this device"} ·{" "}
          {ticked}/{totalSections} sections ticked
        </p>
      ) : null}
      <button
        type="submit"
        formAction="/api/profile/revise"
        className="btn btn-block"
        onClick={(e) => {
          if (!hasText) {
            e.preventDefault();
            setMessage("Write at least one answer or correction first.");
          } else {
            write(key, snapshot(formRef.current!));
          }
        }}
      >
        Update draft
      </button>
      <button
        type="submit"
        formAction="/api/profile/approve"
        className="btn btn-primary btn-block"
        aria-disabled={!allTicked}
        onClick={(e) => {
          if (!allTicked) {
            e.preventDefault();
            setMessage(
              `Tick every section first (${totalSections - ticked} left). Your answers are kept.`,
            );
            scrollToFirstUnticked();
          } else if (
            hasText &&
            !window.confirm(
              "You have answers or corrections you haven't sent. Approving keeps this version as it is and doesn't use them. Approve anyway?",
            )
          ) {
            e.preventDefault();
            setMessage("Tap Update draft to apply your answers first.");
          }
        }}
      >
        {allTicked ? `Approve v${version}` : `Approve (${ticked}/${totalSections})`}
      </button>
    </div>
  );
}
