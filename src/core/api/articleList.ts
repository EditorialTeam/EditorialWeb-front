import type { ArticleResponse } from './types';

export function parseArticle(value: unknown): ArticleResponse {
  const article = value as Record<string, unknown> | null;
  const id = article?.articleId ?? article?.id;
  const info = article?.authorInfo;
  const entries = info && typeof info === 'object' && !Array.isArray(info) ? Object.entries(info) : [];
  const authorAccountId = entries.length === 1 ? Number(entries[0][0]) : article?.authorId ?? article?.authorAccountId;
  if (article && 'authorInfo' in article && (entries.length !== 1 || !/^[1-9]\d*$/.test(entries[0][0]))) throw new Error('Не удалось загрузить статью: неверный формат ответа API.');
  const profile = entries.length === 1 ? entries[0][1] as { displayName?: string | null; avatarObjectKey?: string | null } | null : null;
  if (!(article &&
    typeof id === 'number' && Number.isFinite(id) &&
    typeof article.title === 'string' &&
    typeof article.content === 'string' &&
    (article.coverObjectKey == null || typeof article.coverObjectKey === 'string') &&
    typeof authorAccountId === 'number' && Number.isFinite(authorAccountId)
  )) {
    throw new Error('Не удалось загрузить статью: неверный формат ответа API.');
  }
  return { ...article, id, authorAccountId,
    ...(entries.length ? { authorDisplayName: profile?.displayName ?? null, authorAvatarObjectKey: profile?.avatarObjectKey ?? null } : {}),
  } as ArticleResponse;
}

export function parseArticleList(response: unknown): ArticleResponse[] {
  const articles = Array.isArray(response)
    ? response
    : typeof response === 'object' && response !== null && 'content' in response
      ? response.content
      : undefined;

  if (!Array.isArray(articles)) {
    throw new Error('Не удалось загрузить статьи: неверный формат ответа API.');
  }

  return articles.map(parseArticle);
}

export function parseArticlePage(response: unknown) {
  const content = parseArticleList(response);
  if (Array.isArray(response)) {
    return {
      content,
      totalPages: 1,
      totalElements: content.length,
      number: 0,
      size: content.length,
      first: true,
      last: true,
    };
  }
  const pageObj = response as Record<string, unknown>;
  const totalPages = pageObj.totalPages;
  if (typeof totalPages !== 'number' || !Number.isInteger(totalPages) || totalPages < 0) {
    throw new Error('Не удалось загрузить статьи: неверные данные пагинации API.');
  }
  const totalElements =
    typeof pageObj.totalElements === 'number' && Number.isInteger(pageObj.totalElements)
      ? pageObj.totalElements
      : content.length;
  const number =
    typeof pageObj.number === 'number' && Number.isInteger(pageObj.number) ? pageObj.number : 0;
  const size =
    typeof pageObj.size === 'number' && Number.isInteger(pageObj.size) ? pageObj.size : content.length;
  const first = typeof pageObj.first === 'boolean' ? pageObj.first : number === 0;
  const last = typeof pageObj.last === 'boolean' ? pageObj.last : number >= totalPages - 1;
  return { content, totalPages, totalElements, number, size, first, last };
}
