import type { ArticleResponse } from '../api/types';
import { articleTimestamp } from './articleDate';

export type ArticleSort = 'newest' | 'oldest' | 'title' | 'reactions' | 'comments';

export function compareArticles(a: ArticleResponse, b: ArticleResponse, sort: ArticleSort, scores: Record<number, number> = {}): number {
  const newest = (articleTimestamp(b) ?? 0) - (articleTimestamp(a) ?? 0) || b.id - a.id;
  if (sort === 'oldest') return -newest;
  if (sort === 'title') return a.title.localeCompare(b.title, 'ru') || newest;
  if (sort === 'reactions' || sort === 'comments') return (scores[b.id] ?? 0) - (scores[a.id] ?? 0) || newest;
  return newest;
}
