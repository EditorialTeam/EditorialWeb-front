import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { articlesApi } from '@/core/api/articlesApi';
import { userApi } from '@/core/api/userApi';
import { ArticleResponse, UserProfile } from '@/core/api/types';
import { ArticleCard } from '../catalog/ArticleCard';
import { Avatar } from '@/components/media/Avatar';
import { Button } from '@/components/ui/Button';
import { Pagination } from '@/components/ui/Pagination';

const PAGE_SIZE = 10;

export function UserProfilePage() {
  const { id } = useParams();
  const accountId = Number(id);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [profileLoading, setProfileLoading] = useState(true);
  const [profileError, setProfileError] = useState<string | null>(null);
  const [articles, setArticles] = useState<ArticleResponse[]>([]);
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [totalElements, setTotalElements] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setPage(1);
  }, [accountId]);

  useEffect(() => {
    let active = true;
    setProfile(null);
    setProfileLoading(true);
    setProfileError(null);
    if (!Number.isSafeInteger(accountId) || accountId <= 0) {
      setProfileError('Некорректный ID пользователя.');
      setProfileLoading(false);
      return;
    }
    userApi.getById(accountId)
      .then((data) => {
        if (active) setProfile(data);
      })
      .catch((err: Error) => {
        if (active) setProfileError(err.message);
      })
      .finally(() => {
        if (active) setProfileLoading(false);
      });
    return () => { active = false; };
  }, [accountId]);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError(null);
    if (!Number.isSafeInteger(accountId) || accountId <= 0) {
      setArticles([]);
      setError('Некорректный ID автора.');
      setLoading(false);
      return;
    }
    articlesApi
      .getPage('published', page - 1, PAGE_SIZE, accountId, {
        onUpdate: (fresh) => {
          if (!active) return;
          setArticles(fresh.content);
          setTotalPages(Math.max(1, fresh.totalPages));
          setTotalElements(fresh.totalElements);
        },
      })
      .then((data) => {
        if (!active) return;
        setArticles(data.content);
        setTotalPages(Math.max(1, data.totalPages));
        setTotalElements(data.totalElements);
      })
      .catch((err: Error) => {
        if (active) setError(err.message);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [accountId, page]);

  const name = profile?.displayName || profile?.username || `Пользователь №${accountId}`;
  const createdAt = profile?.createdAt ? new Date(profile.createdAt) : null;

  return (
    <div className="max-w-4xl mx-auto space-y-6">
      <Link to="/">
        <Button variant="ghost">В каталог</Button>
      </Link>
      {profileLoading ? (
        <p role="status">Загрузка профиля…</p>
      ) : profileError ? (
        <p role="alert" className="text-error">{profileError}</p>
      ) : profile && (
        <div className="space-y-4">
          <div className="flex items-center gap-4">
            <Avatar objectKey={profile.avatarObjectKey} name={name} className="w-16 h-16" />
            <div className="min-w-0 space-y-1">
              <h1 className="text-2xl font-bold break-words">{name}</h1>
              {profile.username && <p className="text-sm text-secondary break-words">@{profile.username}</p>}
              {createdAt && Number.isFinite(createdAt.getTime()) && (
                <p className="text-xs text-secondary">
                  На сайте с <time dateTime={profile.createdAt}>{createdAt.toLocaleDateString('ru-RU')}</time>
                </p>
              )}
            </div>
          </div>
          {profile.profileDescription && <p className="text-sm whitespace-pre-wrap break-words">{profile.profileDescription}</p>}
        </div>
      )}
      <h2 className="text-lg font-semibold">
        Опубликованные статьи{!loading && !error ? ` (${totalElements})` : ''}
      </h2>
      {loading ? (
        <p>Загрузка публикаций…</p>
      ) : error ? (
        <p role="alert" className="text-error">
          {error}
        </p>
      ) : (
        <>
          {!articles.length ? (
            <p className="text-secondary">Опубликованные статьи этого автора не найдены.</p>
          ) : (
            <>
              <div className="grid md:grid-cols-2 gap-5">
                {articles.map((article) => (
                  <ArticleCard key={article.id} article={article} />
                ))}
              </div>
              <Pagination
                currentPage={page}
                totalPages={totalPages}
                onPageChange={setPage}
                disabled={loading}
              />
            </>
          )}
        </>
      )}
    </div>
  );
}
