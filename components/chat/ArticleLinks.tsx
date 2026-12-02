import { ExternalLink } from "lucide-react";
import type { Article } from "@/lib/articles";

/** The byline for a set of articles: "Ryan Spillane" when one author, else per link. */
const soleAuthor = (articles: Article[]) => {
  const authors = new Set(articles.map((a) => a.author));
  return authors.size === 1 ? [...authors][0] : null;
};

/** A link to a CRO's article, opening in a new tab. */
export function ArticleLink({ article, showAuthor = true, compact = false }: { article: Article; showAuthor?: boolean; compact?: boolean }) {
  return (
    <a href={article.url} target="_blank" rel="noopener noreferrer" className={`inline-flex items-start gap-1.5 link ${compact ? "text-xs" : "text-sm"}`}>
      <ExternalLink aria-hidden className={`${compact ? "w-3 h-3 mt-0.5" : "w-3.5 h-3.5 mt-1"} shrink-0`} />
      <span>
        {article.title}
        {showAuthor && article.author ? <span style={{ color: "var(--muted-foreground)" }}> · {article.author}</span> : null}
        <span className="sr-only"> (opens in a new tab)</span>
      </span>
    </a>
  );
}

/** Under an answer: the CROs' articles behind it, to read more. */
export function ArticleLinks({ articles }: { articles: Article[] }) {
  if (!articles.length) return null;
  const author = soleAuthor(articles);
  return (
    <aside aria-label="Read more" className="max-w-3xl space-y-1">
      <div className="text-xs font-semibold uppercase tracking-wide" style={{ color: "var(--muted-foreground)", fontFamily: "var(--font-mono)" }}>
        Read more{author ? ` from ${author}` : ""}
      </div>
      <ul className="space-y-1">
        {articles.map((a) => (
          <li key={a.url}>
            <ArticleLink article={a} showAuthor={!author} />
          </li>
        ))}
      </ul>
    </aside>
  );
}
