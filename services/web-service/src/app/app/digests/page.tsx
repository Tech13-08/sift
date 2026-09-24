"use client";

import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { Suspense, useDeferredValue, useEffect, useState } from "react";
import { RequireAuth } from "@/components/require-auth";
import { apiGet, type DigestListItem } from "@/lib/api";
import { stripDiscordMarkdown } from "@/lib/discord-text";
import { highlightPreview } from "@/lib/highlight";
import { Empty, EmptyDescription, EmptyHeader, EmptyTitle } from "@/components/ui/empty";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";

const PREVIEW_LIMIT = 160;

function DigestsList() {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const urlQ = (searchParams.get("q") || "").trim();
  const [query, setQuery] = useState(urlQ);
  const deferredQuery = useDeferredValue(query.trim());
  const [digests, setDigests] = useState<DigestListItem[] | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const queryParam = searchParams.get("q");
    if (queryParam) {
      setQuery(queryParam);
    }
  }, [searchParams]);

  useEffect(() => {
    const next = deferredQuery;
    const current = (searchParams.get("q") || "").trim();
    if (next === current) return;
    const params = new URLSearchParams(searchParams.toString());
    if (next) params.set("q", next);
    else params.delete("q");
    const qs = params.toString();
    router.replace(qs ? `${pathname}?${qs}` : pathname, { scroll: false });
  }, [deferredQuery, pathname, router, searchParams]);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      setLoading(true);
      const params = new URLSearchParams({ limit: "50" });
      if (deferredQuery) params.set("q", deferredQuery);
      const res = await apiGet<{ digests: DigestListItem[] }>(`/api/digests?${params}`);
      if (cancelled) return;
      setDigests(res.ok ? res.data.digests : []);
      setLoading(false);
    })();
    return () => {
      cancelled = true;
    };
  }, [deferredQuery]);

  return (
    <div className="flex flex-col gap-6">
      <div>
        <h1 className="font-display text-3xl tracking-tight">Digests</h1>
        <p className="mt-2 text-muted-foreground">
          Re-read what Sift sent to Discord. Search by sender, subject, or summary — not the same as Ask.
        </p>
        <Input
          className="mt-4 max-w-md"
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Search digests..."
          aria-label="Search digests"
        />
      </div>

      {loading && !digests ? (
        <div className="flex flex-col gap-3">
          <Skeleton className="h-20 w-full" />
          <Skeleton className="h-20 w-full" />
        </div>
      ) : !digests || digests.length === 0 ? (
        <Empty className="border border-border/60 bg-card/40">
          <EmptyHeader>
            <EmptyTitle>
              {deferredQuery ? "No matching digests" : "No digests yet"}
            </EmptyTitle>
            <EmptyDescription>
              {deferredQuery
                ? `Nothing matched “${deferredQuery}”. Try another sender or keyword.`
                : "After your first daily note, it will show up here."}
            </EmptyDescription>
          </EmptyHeader>
        </Empty>
      ) : (
        <ul
          className={`animate-sift-stagger flex flex-col gap-2 ${loading ? "opacity-60" : ""}`}
        >
          {digests.map((d) => {
            const preview = d.summary?.trim()
              ? stripDiscordMarkdown(d.summary)
              : "Digest";
            const href = deferredQuery
              ? `/app/digests/${d.id}?q=${encodeURIComponent(deferredQuery)}`
              : `/app/digests/${d.id}`;
            return (
              <li key={d.id}>
                <Link
                  href={href}
                  className="block rounded-lg border border-border/60 bg-card/50 p-4 transition-colors hover:border-amber/40"
                >
                  <p className="text-sm text-muted-foreground">
                    {new Date(d.created_at).toLocaleString()} · {d.kind}
                  </p>
                  <p className="mt-1 text-foreground">
                    {highlightPreview(preview, deferredQuery, PREVIEW_LIMIT)}
                  </p>
                </Link>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

export default function DigestsPage() {
  return (
    <RequireAuth>
      {() => (
        <Suspense
          fallback={
            <div className="flex flex-col gap-3">
              <Skeleton className="h-20 w-full" />
              <Skeleton className="h-20 w-full" />
            </div>
          }
        >
          <DigestsList />
        </Suspense>
      )}
    </RequireAuth>
  );
}
