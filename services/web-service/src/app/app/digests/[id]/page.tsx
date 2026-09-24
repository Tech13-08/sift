"use client";

import Link from "next/link";
import { useParams, useSearchParams } from "next/navigation";
import { Suspense, useEffect, useMemo, useState } from "react";
import { RequireAuth } from "@/components/require-auth";
import { apiGet, type DigestListItem, type DigestMessage } from "@/lib/api";
import { DiscordText } from "@/lib/discord-text";
import { highlightMatch } from "@/lib/highlight";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";

function DigestDetail() {
  const params = useParams<{ id: string }>();
  const searchParams = useSearchParams();
  const highlight = (searchParams.get("q") || "").trim();
  const [digest, setDigest] = useState<DigestListItem | null>(null);
  const [messages, setMessages] = useState<DigestMessage[] | null>(null);
  const [error, setError] = useState(false);

  useEffect(() => {
    (async () => {
      const res = await apiGet<{ digest: DigestListItem; messages: DigestMessage[] }>(
        `/api/digests/${params.id}`
      );
      if (!res.ok) {
        setError(true);
        return;
      }
      setDigest(res.data.digest);
      setMessages(res.data.messages);
    })();
  }, [params.id]);

  const kept = useMemo(
    () => (messages || []).filter((m) => m.kind === "notice" || !m.kind),
    [messages]
  );
  const skipped = useMemo(
    () => (messages || []).filter((m) => m.kind === "promo"),
    [messages]
  );

  const byMailbox = useMemo(() => {
    const map = new Map<string, DigestMessage[]>();
    for (const m of kept) {
      const key = m.mailbox || "inbox";
      if (!map.has(key)) map.set(key, []);
      map.get(key)!.push(m);
    }
    return [...map.entries()];
  }, [kept]);

  if (error) {
    return <p className="text-coral">Digest not found.</p>;
  }
  if (!digest || !messages) {
    return <Skeleton className="h-40 w-full" />;
  }

  const backHref = highlight
    ? `/app/digests?q=${encodeURIComponent(highlight)}`
    : "/app/digests";

  return (
    <div className="flex flex-col gap-6">
      <div>
        <Link href={backHref} className="text-sm text-muted-foreground hover:text-foreground">
          ← Digests
        </Link>
        <h1 className="font-display mt-3 text-3xl tracking-tight">Digest</h1>
        <p className="mt-2 text-sm text-muted-foreground">
          {new Date(digest.created_at).toLocaleString()} · {digest.kind}
          {highlight ? (
            <>
              {" · "}
              <span className="text-amber">matches “{highlight}”</span>
            </>
          ) : null}
        </p>
        {digest.summary ? (
          <DiscordText className="mt-4" text={digest.summary} highlight={highlight || null} />
        ) : null}
      </div>

      {byMailbox.length === 0 ? (
        <p className="text-muted-foreground">No kept mail in this digest.</p>
      ) : (
        byMailbox.map(([mailbox, items]) => (
          <section key={mailbox} className="flex flex-col gap-3">
            <h2 className="text-sm font-medium text-teal">
              {highlightMatch(mailbox, highlight)}
            </h2>
            <ul className="flex flex-col gap-2">
              {items.map((m) => (
                <li key={m.id} className="rounded-lg border border-border/60 bg-card/50 p-4">
                  <p className="font-medium text-amber">
                    {highlightMatch(
                      m.fact_summary || m.subject || "(no subject)",
                      highlight
                    )}
                  </p>
                  <p className="mt-1 text-sm text-muted-foreground">
                    {highlightMatch(m.from_address, highlight)}
                  </p>
                  {m.outcome ? (
                    <p className="mt-2 text-xs text-muted-foreground">
                      {highlightMatch(m.outcome, highlight)}
                    </p>
                  ) : null}
                </li>
              ))}
            </ul>
          </section>
        ))
      )}

      {skipped.length > 0 ? (
        <details className="rounded-lg border border-border/40 bg-card/30 p-4">
          <summary className="cursor-pointer text-sm text-muted-foreground">
            Skipped noise ({skipped.length})
          </summary>
          <ul className="mt-3 flex flex-col gap-2">
            {skipped.map((m) => (
              <li key={m.id} className="text-sm text-muted-foreground">
                <Badge variant="outline" className="mr-2">
                  skip
                </Badge>
                {highlightMatch(`${m.from_address} - ${m.subject}`, highlight)}
              </li>
            ))}
          </ul>
        </details>
      ) : null}
    </div>
  );
}

export default function DigestDetailPage() {
  return (
    <RequireAuth>
      {() => (
        <Suspense fallback={<Skeleton className="h-40 w-full" />}>
          <DigestDetail />
        </Suspense>
      )}
    </RequireAuth>
  );
}
