import { FormEvent, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { CommentResponse } from '@/core/api/types';
import { commentsApi } from '@/core/api/commentsApi';
import { useAuth } from '@/core/auth/AuthContext';
import { Button } from '@/components/ui/Button';
import { ConfirmDialog } from '@/components/ui/ConfirmDialog';
import { CommentComposer } from './CommentComposer';
import { Avatar } from '@/components/media/Avatar';
import { useUserProfile } from '@/core/profile/useUserProfile';
import { Reply, Edit2, Trash2, ChevronDown, ChevronUp } from 'lucide-react';

interface Props {
  comment: CommentResponse;
  articleId: number;
  articleAuthorId: number;
  isPublished: boolean;
  onRefresh: () => void;
  depth?: number;
  refreshVersion?: number;
}

export function CommentItem({ comment, articleId, articleAuthorId, isPublished, onRefresh, depth = 0, refreshVersion = 0 }: Props) {
  const { user, isAuthenticated } = useAuth();
  const [editing, setEditing] = useState(false);
  const [editContent, setEditContent] = useState(comment.content);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [replyOpen, setReplyOpen] = useState(false);
  const [replies, setReplies] = useState<CommentResponse[]>([]);
  const [repliesPage, setRepliesPage] = useState(0);
  const [repliesTotalPages, setRepliesTotalPages] = useState(0);
  const [repliesCount, setRepliesCount] = useState<number | null>(null);
  const [loadingMoreReplies, setLoadingMoreReplies] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const [loadingReplies, setLoadingReplies] = useState(false);
  const [replyError, setReplyError] = useState<string | null>(null);
  const [revision, setRevision] = useState(0);
  const replyButton = useRef<HTMLButtonElement>(null);
  const own = user?.accountId === comment.authorAccountId;
  const profile = useUserProfile(comment.authorAccountId, own);
  const name = profile?.displayName || comment.authorDisplayName || profile?.username || `Пользователь №${comment.authorAccountId}`;
  const canDelete = user?.role === 'ADMIN' || (user?.role === 'AUTHOR' && user.accountId === articleAuthorId) || ((user?.role === 'USER' || user?.role === 'EDITOR') && own);
  const canReply = isAuthenticated && isPublished && !comment.deleted;

  useEffect(() => { if (!editing) setEditContent(comment.content); }, [comment.content, editing]);
  useEffect(() => {
    let active = true;
    const update = (count: number) => { if (active) setRepliesCount(count); };
    void commentsApi.getReplyCount(articleId, comment.id, {
      force: revision > 0 || refreshVersion > 0,
      onUpdate: update,
    }).then(update).catch(() => { /* Opening the thread can retry and supplies its total. */ });
    return () => { active = false; };
  }, [articleId, comment.id, revision, refreshVersion]);
  useEffect(() => {
    if (!expanded) return;
    let active = true;
    setLoadingReplies(true); setReplyError(null);
    commentsApi.getReplies(articleId, comment.id, 0, 10, { force: revision > 0 })
      .then(data => {
        if (!active) return;
        setReplies(data.content);
        setRepliesPage(data.number);
        setRepliesTotalPages(data.totalPages);
        setRepliesCount(data.totalElements);
      })
      .catch((err: Error) => { if (active) setReplyError(err.message); })
      .finally(() => { if (active) setLoadingReplies(false); });
    return () => { active = false; };
  }, [articleId, comment.id, expanded, revision]);

  const loadMoreReplies = async () => {
    if (loadingMoreReplies || repliesPage + 1 >= repliesTotalPages) return;
    setLoadingMoreReplies(true);
    setReplyError(null);
    try {
      const next = await commentsApi.getReplies(articleId, comment.id, repliesPage + 1, 10);
      setReplies(prev => {
        const seen = new Set(prev.map(item => item.id));
        return [...prev, ...next.content.filter(item => !seen.has(item.id))];
      });
      setRepliesPage(next.number);
      setRepliesTotalPages(next.totalPages);
      setRepliesCount(next.totalElements);
    } catch (err) {
      setReplyError((err as Error).message);
    } finally {
      setLoadingMoreReplies(false);
    }
  };

  const save = async (event: FormEvent) => {
    event.preventDefault();
    if (saving || !editContent.trim()) return;
    setSaving(true); setError(null);
    try { await commentsApi.edit(articleId, comment.id, { content: editContent.trim() }); setEditing(false); onRefresh(); }
    catch (err) { setError((err as Error).message); }
    finally { setSaving(false); }
  };
  const remove = async () => {
    setDeleting(true); setError(null);
    try { await commentsApi.delete(articleId, comment.id); setDeleteOpen(false); setReplyOpen(false); onRefresh(); }
    catch (err) { setError((err as Error).message); setDeleteOpen(false); }
    finally { setDeleting(false); }
  };
  const closeReply = () => { setReplyOpen(false); replyButton.current?.focus({ preventScroll: true }); };
  const reply = async (content: string) => {
    if (!canReply) throw new Error('Ответить на этот комментарий сейчас нельзя.');
    const created = await commentsApi.create(articleId, { content, parentId: comment.id });
    setReplies(current => [created, ...current.filter(item => item.id !== created.id)]);
    setRepliesCount(count => count === null ? null : count + 1);
    setExpanded(true);
    setRevision(value => value + 1);
    closeReply();
  };
  const date = new Date(comment.createdAt);
  const dateLabel = Number.isFinite(date.getTime()) ? date.toLocaleString('ru-RU', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : null;

  return (
    <article className={`comment-item ${depth === 0 ? 'comment-item--root' : ''}`}>
      <div className="comment-heading">
        <Link to={`/user/${comment.authorAccountId}`} aria-label={`Профиль ${name}`} className="comment-heading__avatar"><Avatar objectKey={profile?.avatarObjectKey} name={name} className="w-8 h-8 text-xs" /></Link>
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 min-w-0 text-xs text-secondary">
        <Link to={`/user/${comment.authorAccountId}`} className="font-semibold text-on-surface hover:underline">{name}</Link>
        {comment.authorAccountId === articleAuthorId && <span>Автор статьи</span>}
        {dateLabel && <time dateTime={comment.createdAt}>{dateLabel}</time>}
        {comment.updatedAt && !comment.deleted && <span>изменено</span>}
        </div>
      </div>
      {editing ? <form onSubmit={save} className="space-y-3 mt-3"><label className="sr-only" htmlFor={`edit-comment-${comment.id}`}>Изменить комментарий</label><textarea id={`edit-comment-${comment.id}`} value={editContent} disabled={saving} onChange={event => setEditContent(event.target.value)} required maxLength={5000} rows={3} className="comment-composer__input" /><div className="flex justify-end gap-2"><Button variant="ghost" size="sm" disabled={saving} onClick={() => setEditing(false)}>Отмена</Button><Button type="submit" size="sm" isLoading={saving} disabled={!editContent.trim()}>Сохранить</Button></div></form>
        : <p className={`mt-2 text-sm leading-relaxed whitespace-pre-wrap break-words ${comment.deleted ? 'text-secondary italic' : 'text-on-surface'}`}>{comment.deleted ? 'Комментарий удалён' : comment.content}</p>}
      {error && <p role="alert" className="mt-2 text-sm text-error">{error}</p>}
      <div className="comment-actions">
        {canReply && <button ref={replyButton} type="button" aria-expanded={replyOpen} aria-controls={`reply-to-${comment.id}`} onClick={() => { if (replyOpen) closeReply(); else setReplyOpen(true); }}><Reply className="w-3.5 h-3.5" />Ответить</button>}
        {!comment.deleted && own && !editing && <button type="button" onClick={() => { setError(null); setEditing(true); }}><Edit2 className="w-3.5 h-3.5" />Изменить</button>}
        {!comment.deleted && canDelete && <button type="button" disabled={deleting} onClick={() => setDeleteOpen(true)}><Trash2 className="w-3.5 h-3.5" />Удалить</button>}
        <button type="button" aria-expanded={expanded} aria-controls={`comment-replies-${comment.id}`} onClick={() => setExpanded(value => !value)}>{expanded ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}{expanded ? 'Скрыть ответы' : 'Ответы'}{repliesCount !== null && <span className="comment-reply-count tabular-nums">{repliesCount}</span>}</button>
      </div>
      {replyOpen && canReply && <div id={`reply-to-${comment.id}`} className="mt-4"><CommentComposer label={`Ответ пользователю ${name}`} submitLabel="Ответить" onSubmit={reply} onCancel={closeReply} focusOnMount /></div>}
      {expanded && <div id={`comment-replies-${comment.id}`} className={`comment-thread ${depth < 3 ? 'comment-thread--indented' : ''}`} aria-busy={loadingReplies}>
        {loadingReplies && !replies.length && <p className="text-sm text-secondary">Загрузка ответов…</p>}
        {replyError && <div className="space-y-2"><p role="alert" className="text-sm text-error">{replyError}</p><Button variant="ghost" size="sm" onClick={() => setRevision(value => value + 1)}>Повторить</Button></div>}
        {!loadingReplies && !replyError && !replies.length && <p className="text-sm text-secondary">Ответов пока нет.</p>}
        {replies.map(item => <CommentItem key={item.id} comment={item} articleId={articleId} articleAuthorId={articleAuthorId} isPublished={isPublished} depth={depth + 1} refreshVersion={refreshVersion} onRefresh={() => { setRevision(value => value + 1); onRefresh(); }} />)}
        {repliesPage + 1 < repliesTotalPages && (
          <div className="pt-2">
            <Button variant="ghost" size="sm" isLoading={loadingMoreReplies} onClick={() => void loadMoreReplies()}>
              Показать ещё ответы
            </Button>
          </div>
        )}
      </div>}
      <ConfirmDialog isOpen={deleteOpen} onClose={() => setDeleteOpen(false)} onConfirm={remove} isLoading={deleting} title="Удалить комментарий?" description="Текст будет заменён отметкой об удалении. Ответы сохранятся." confirmLabel="Удалить" />
    </article>
  );
}
