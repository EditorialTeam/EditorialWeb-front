import { useCallback, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { CommentResponse } from '@/core/api/types';
import { commentsApi } from '@/core/api/commentsApi';
import { useAuth } from '@/core/auth/AuthContext';
import { Button } from '@/components/ui/Button';
import { CommentItem } from './CommentItem';
import { CommentComposer } from './CommentComposer';
import { RefreshCw } from 'lucide-react';

interface CommentsSectionProps { articleId: number; articleAuthorId: number; isPublished: boolean }

const ROOT_PAGE_SIZE = 20;

function mergeUniqueComments(existing: CommentResponse[], incoming: CommentResponse[]): CommentResponse[] {
  const seen = new Set(existing.map((c) => c.id));
  return [...existing, ...incoming.filter((c) => !seen.has(c.id))];
}

export function CommentsSection({ articleId, articleAuthorId, isPublished }: CommentsSectionProps) {
  const { isAuthenticated, user } = useAuth();
  const [comments, setComments] = useState<CommentResponse[]>([]);
  const [page, setPage] = useState(0);
  const [totalPages, setTotalPages] = useState(0);
  const [totalElements, setTotalElements] = useState(0);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [revision, setRevision] = useState(0);
  const requestId = useRef(0);

  const loadComments = useCallback(async (force = false) => {
    const current = ++requestId.current;
    setRefreshing(true);
    setError(null);
    try {
      const data = await commentsApi.getRootComments(articleId, 0, ROOT_PAGE_SIZE, { force });
      if (current !== requestId.current) return;
      setComments(data.content);
      setPage(data.number);
      setTotalPages(data.totalPages);
      setTotalElements(data.totalElements);
      if (force) setRevision(value => value + 1);
    } catch (err) {
      if (current === requestId.current) setError((err as Error).message);
    } finally {
      if (current === requestId.current) { setLoading(false); setRefreshing(false); }
    }
  }, [articleId]);

  const loadMore = async () => {
    if (loadingMore || page + 1 >= totalPages) return;
    const current = requestId.current;
    setLoadingMore(true);
    setError(null);
    try {
      const next = await commentsApi.getRootComments(articleId, page + 1, ROOT_PAGE_SIZE);
      if (current !== requestId.current) return;
      setComments((prev) => mergeUniqueComments(prev, next.content));
      setPage(next.number);
      setTotalPages(next.totalPages);
      setTotalElements(next.totalElements);
    } catch (err) {
      if (current === requestId.current) setError((err as Error).message);
    } finally {
      if (current === requestId.current) setLoadingMore(false);
    }
  };

  useEffect(() => {
    setComments([]);
    setPage(0);
    setTotalPages(0);
    setTotalElements(0);
    setLoading(true);
    void loadComments();
    return () => { requestId.current++; };
  }, [loadComments, isAuthenticated, user?.accountId]);

  const create = async (content: string) => {
    if (!isAuthenticated || !isPublished) throw new Error('Комментирование сейчас недоступно.');
    const created = await commentsApi.create(articleId, { content, parentId: null });
    requestId.current++;
    setLoading(false); setRefreshing(false);
    setComments(current => [created, ...current.filter(comment => comment.id !== created.id)]);
    setTotalElements(count => count + 1);
    void loadComments(true);
  };

  const hasMore = page + 1 < totalPages;

  return (
    <section className="mt-12 pt-8 border-t border-outline-variant space-y-6" aria-label="Комментарии">
      <div className="flex items-center justify-between gap-3">
        <h2 className="text-xl font-semibold">
          Комментарии{totalElements > 0 ? ` (${totalElements})` : ''}
        </h2>
        <button type="button" onClick={() => void loadComments(true)} disabled={refreshing} aria-label="Обновить комментарии" className="flex items-center gap-2 text-sm text-secondary hover:text-primary disabled:opacity-50"><RefreshCw className={`w-4 h-4 ${refreshing ? 'animate-spin' : ''}`} /><span className="hidden sm:inline">Обновить</span></button>
      </div>
      {!isAuthenticated ? <p className="text-sm text-secondary"><Link to="/auth" className="text-primary hover:underline">Войдите</Link>, чтобы оставлять комментарии.</p>
        : !isPublished ? <p className="text-sm text-secondary">Комментирование доступно после публикации статьи.</p>
          : <CommentComposer key={`${articleId}-${user?.accountId}`} label="Ваш комментарий" submitLabel="Опубликовать" onSubmit={create} />}
      {error && <p role="alert" className="text-sm text-error">{error}</p>}
      <div aria-busy={refreshing || loadingMore}>
        {loading ? <p className="py-6 text-sm text-secondary">Загрузка комментариев…</p>
          : !comments.length && !error ? <p className="py-6 text-sm text-secondary">Комментариев пока нет.</p>
            : (
              <>
                {comments.map(comment => <CommentItem key={comment.id} comment={comment} articleId={articleId} articleAuthorId={articleAuthorId} isPublished={isPublished} refreshVersion={revision} onRefresh={() => void loadComments(true)} />)}
                {hasMore && (
                  <div className="pt-4">
                    <Button variant="outline" size="sm" isLoading={loadingMore} onClick={() => void loadMore()}>
                      Показать ещё комментарии
                    </Button>
                  </div>
                )}
              </>
            )}
      </div>
    </section>
  );
}
