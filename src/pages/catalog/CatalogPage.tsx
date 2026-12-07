import React, { useState, useEffect, useMemo, useCallback, useRef, useId } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { articlesApi } from '@/core/api/articlesApi';
import { ArticleResponse, ArticleScope } from '@/core/api/types';
import { useAuth } from '@/core/auth/AuthContext';
import { ArticleCard } from './ArticleCard';
import { Button } from '@/components/ui/Button';
import { Pagination } from '@/components/ui/Pagination';
import { Select, SelectOption } from '@/components/ui/Select';
import { loadArticlePopularity } from '@/core/api/articlePopularity';
import { compareArticles, ArticleSort } from '@/core/utils/articleSort';
import {
  Search,
  PenSquare,
  BookOpen,
  RefreshCw,
  X,
  User as UserIcon,
  ArrowDownWideNarrow,
  ArrowUpNarrowWide,
  ArrowDownAZ,
  Users,
  SlidersHorizontal,
  ChevronDown,
  Smile,
  MessageCircle,
  LockKeyhole,
} from 'lucide-react';

interface PopularityState {
  key: string;
  status: 'loading' | 'ready' | 'error';
  scores: Record<number, number>;
  loaded: number;
  error?: string;
}
const EMPTY_SCORES: Record<number, number> = {};

export const CatalogPage: React.FC = () => {
  const { user, canWrite, canModerate, isAuthenticated, isLoading: authLoading } = useAuth();
  const [searchParams, setSearchParams] = useSearchParams();
  const requestedView = searchParams.get('view');
  const scope: ArticleScope = requestedView === 'my' && isAuthenticated ? 'my'
    : requestedView === 'review' && canModerate ? 'review' : 'published';
  const requestId = useRef(0);

  const [articles, setArticles] = useState<ArticleResponse[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Filters and sorting
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedAuthor, setSelectedAuthor] = useState<string>('all');
  const [sortBy, setSortBy] = useState<ArticleSort>('newest');
  const [filtersOpen, setFiltersOpen] = useState(false);
  const filtersId = useId();
  const filtersButton = useRef<HTMLButtonElement>(null);
  const [popularity, setPopularity] = useState<PopularityState | null>(null);
  const [rankingRevision, setRankingRevision] = useState(0);
  const forceRankingRefresh = useRef(false);
  const refreshRanking = () => { forceRankingRefresh.current = true; setRankingRevision(value => value + 1); };

  // Pagination (prepared for server pagination)
  const [currentPage, setCurrentPage] = useState(1);
  const pageSize = 6;

  const loadArticles = useCallback(async (force = false) => {
    const currentRequest = ++requestId.current;
    if (authLoading) return;
    setIsLoading(true);
    setError(null);
    try {
      const data = await articlesApi.getAll(scope, undefined, {
        force,
        onUpdate: (fresh) => {
          if (currentRequest === requestId.current) {
            setArticles(fresh);
          }
        },
      });
      if (currentRequest !== requestId.current) return;
      setArticles(data);
    } catch (err: any) {
      if (currentRequest !== requestId.current) return;
      setError(err.message || 'Не удалось загрузить список статей');
    } finally {
      if (currentRequest === requestId.current) setIsLoading(false);
    }
  }, [scope, isAuthenticated, authLoading]);

  useEffect(() => {
    loadArticles();
    return () => { requestId.current += 1; };
  }, [loadArticles]);

  useEffect(() => {
    if ((sortBy === 'reactions' || sortBy === 'comments')
      && (scope !== 'published' || (sortBy === 'reactions' && !isAuthenticated))) setSortBy('newest');
  }, [scope, sortBy, isAuthenticated]);

  useEffect(() => {
    if (!filtersOpen) return;
    const close = (event: KeyboardEvent) => {
      if (event.key === 'Escape') { setFiltersOpen(false); filtersButton.current?.focus(); }
    };
    document.addEventListener('keydown', close);
    return () => document.removeEventListener('keydown', close);
  }, [filtersOpen]);

  const popularityMetric = scope === 'published' && (sortBy === 'reactions' || sortBy === 'comments') ? sortBy : null;
  const popularityIds = useMemo(() => articles.filter(a => !a.status || a.status === 'PUBLISHED').map(a => a.id).sort((a, b) => a - b).join(','), [articles]);
  const popularityKey = `${popularityMetric}:${user?.accountId ?? 'guest'}:${rankingRevision}:${popularityIds}`;
  const currentPopularity = popularity?.key === popularityKey ? popularity : null;
  const scores = currentPopularity?.status === 'ready' ? currentPopularity.scores : EMPTY_SCORES;

  useEffect(() => {
    if (!popularityMetric || isLoading || authLoading || error || (popularityMetric === 'reactions' && !isAuthenticated)) return;
    let active = true;
    const force = forceRankingRefresh.current;
    forceRankingRefresh.current = false;
    const ids = popularityIds ? popularityIds.split(',').map(Number) : [];
    setPopularity({ key: popularityKey, status: 'loading', scores: {}, loaded: 0 });
    void loadArticlePopularity(ids, popularityMetric, {
      force,
      isCancelled: () => !active,
      onProgress: loaded => { if (active) setPopularity(current => current?.key === popularityKey ? { ...current, loaded } : current); },
    }).then(result => {
      if (active) setPopularity({ key: popularityKey, status: 'ready', scores: result, loaded: ids.length });
    }).catch((err: Error) => {
      if (active) setPopularity({ key: popularityKey, status: 'error', scores: {}, loaded: 0, error: err.message || 'Не удалось загрузить популярные статьи.' });
    });
    return () => { active = false; };
  }, [popularityMetric, popularityIds, popularityKey, rankingRevision, isLoading, authLoading, error, isAuthenticated]);

  // Unique authors for filter dropdown
  const authorOptions = useMemo(() => {
    const ids = Array.from(new Set(articles.map((a) => a.authorAccountId))).sort(
      (a, b) => a - b
    );
    return ids;
  }, [articles]);

  const authorSelectOptions: SelectOption[] = useMemo(() => {
    return [
      { value: 'all', label: 'Все авторы', icon: <Users className="w-3.5 h-3.5" /> },
      ...authorOptions.map((id) => {
        const articleWithAuthor = articles.find((a) => a.authorAccountId === id);
        const name = articleWithAuthor?.authorDisplayName || `Автор №${id}`;
        return {
          value: String(id),
          label: name,
          icon: <UserIcon className="w-3.5 h-3.5" />,
        };
      }),
    ];
  }, [authorOptions, articles]);

  const sortSelectOptions: SelectOption[] = [
    { value: 'newest', label: 'Сначала новые', icon: <ArrowDownWideNarrow className="w-3.5 h-3.5" /> },
    { value: 'oldest', label: 'Сначала старые', icon: <ArrowUpNarrowWide className="w-3.5 h-3.5" /> },
    { value: 'title', label: 'По названию', icon: <ArrowDownAZ className="w-3.5 h-3.5" /> },
    ...(scope === 'published' ? [
      ...(isAuthenticated ? [{ value: 'reactions', label: 'По реакциям', icon: <Smile className="w-3.5 h-3.5" /> }] : []),
      { value: 'comments', label: 'Обсуждаемые', icon: <MessageCircle className="w-3.5 h-3.5" /> },
    ] : []),
  ];

  // Filter & sort logic
  const filteredArticles = useMemo(() => {
    return articles
      .filter((article) => {
        const matchesQuery =
          !searchQuery.trim() ||
          article.title.toLowerCase().includes(searchQuery.toLowerCase().trim()) ||
          article.content.toLowerCase().includes(searchQuery.toLowerCase().trim()) ||
          String(article.id) === searchQuery.trim();

        const matchesAuthor =
          selectedAuthor === 'all' || String(article.authorAccountId) === selectedAuthor;

        return matchesQuery && matchesAuthor;
      })
      .sort((a, b) => compareArticles(a, b, sortBy, scores));
  }, [articles, searchQuery, selectedAuthor, sortBy, scores]);

  // Client pagination slice
  const totalPages = Math.max(1, Math.ceil(filteredArticles.length / pageSize));
  const paginatedArticles = useMemo(() => {
    const start = (currentPage - 1) * pageSize;
    return filteredArticles.slice(start, start + pageSize);
  }, [filteredArticles, currentPage, pageSize]);

  // Reset to first page when search/filters change
  useEffect(() => {
    setCurrentPage(1);
  }, [searchQuery, selectedAuthor, sortBy, scope]);

  useEffect(() => {
    setCurrentPage((page) => Math.min(page, totalPages));
  }, [totalPages]);

  const showLead = scope === 'published' && currentPage === 1 && (sortBy === 'newest' || popularityMetric !== null)
    && !searchQuery.trim() && selectedAuthor === 'all';
  const hiddenFilterCount = Number(selectedAuthor !== 'all') + Number(sortBy === 'oldest' || sortBy === 'title');
  const resetFilters = () => { setSearchQuery(''); setSelectedAuthor('all'); setSortBy('newest'); };

  return (
    <div className="space-y-8 animate-in fade-in duration-200">
      {/* Publication masthead and filters */}
      <div className="feed-heading">
        <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
          <div>
            <h1 className="feed-heading__title">
              {scope === 'published' ? 'Лента' : scope === 'my' ? 'Мои статьи' : 'На проверке'}
            </h1>
          </div>

          {canWrite && (
            <Link to="/editor">
              <Button size="md" className="shrink-0 gap-2">
                <PenSquare className="w-4 h-4" />
                Новая статья
              </Button>
            </Link>
          )}
        </div>

        {/* Scope View Buttons */}
        <div className="feed-tabs" role="navigation" aria-label="Разделы публикаций">
          {([
            ['published', 'Публикации', true],
            ['my', 'Мои статьи', isAuthenticated],
            ['review', 'На проверке', canModerate],
          ] as const).filter(([, , visible]) => visible).map(([view, label]) => (
            <button
              key={view}
              type="button"
              aria-current={scope === view ? 'page' : undefined}
              className={`feed-tabs__item${scope === view ? ' feed-tabs__item--active' : ''}`}
              onClick={() => {
                setSearchParams(view === 'published' ? {} : { view });
                setSelectedAuthor('all');
              }}
            >
              {label}
            </button>
          ))}
        </div>

        {/* Search stays visible; secondary controls expand beneath it. */}
        <div className="feed-search-row">
          {/* Search Bar */}
          <div className="feed-search">
            <Search className="w-4 h-4 text-on-surface-variant/70 absolute left-3.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              aria-label="Поиск статей" placeholder="Поиск статей"
              className="feed-search__input"
            />
            {searchQuery && (
              <button
                onClick={() => setSearchQuery('')}
                aria-label="Очистить поиск"
                className="absolute right-3 top-1/2 -translate-y-1/2 text-on-surface-variant hover:text-on-surface"
              >
                <X className="w-4 h-4" />
              </button>
            )}
          </div>

          <button ref={filtersButton} type="button" className={`feed-filter-toggle${filtersOpen ? ' feed-filter-toggle--open' : ''}`} aria-expanded={filtersOpen} aria-controls={filtersId} onClick={() => setFiltersOpen(value => !value)}><SlidersHorizontal className="w-4 h-4" /><span>Фильтры</span>{hiddenFilterCount > 0 && <span className="feed-filter-count">{hiddenFilterCount}</span>}<ChevronDown className={`w-3.5 h-3.5 transition-transform ${filtersOpen ? 'rotate-180' : ''}`} /></button>
        </div>

        <div id={filtersId} className="feed-filter-panel" hidden={!filtersOpen}>
          <Select label="Автор" value={selectedAuthor} onChange={setSelectedAuthor} options={authorSelectOptions} placeholder="Все авторы" />
          <Select label="Порядок статей" value={sortBy} onChange={value => setSortBy(value as ArticleSort)} options={sortSelectOptions} placeholder="Сортировка" />
        </div>

        {scope === 'published' && <div className="feed-sort-modes" role="group" aria-label="Порядок публикаций">
          <button type="button" aria-pressed={sortBy === 'newest'} onClick={() => setSortBy('newest')}>Новые</button>
          {isAuthenticated ? <button type="button" aria-pressed={sortBy === 'reactions'} onClick={() => setSortBy('reactions')}><Smile className="w-3.5 h-3.5" />По реакциям</button> : <Link to="/auth" title="Войдите, чтобы сортировать по реакциям"><LockKeyhole className="w-3.5 h-3.5" />По реакциям</Link>}
          <button type="button" aria-pressed={sortBy === 'comments'} onClick={() => setSortBy('comments')}><MessageCircle className="w-3.5 h-3.5" />Обсуждаемые</button>
        </div>}
        {popularityMetric && <p className="feed-sort-description">{popularityMetric === 'reactions' ? 'По сумме всех реакций читателей.' : 'По числу начатых обсуждений под статьёй.'}</p>}

        {(selectedAuthor !== 'all' || sortBy === 'oldest' || sortBy === 'title' || searchQuery.trim()) && <div className="feed-active-filters">
          {selectedAuthor !== 'all' && <span className="feed-filter-chip"><Link to={`/user/${selectedAuthor}`}>{authorSelectOptions.find(o => o.value === selectedAuthor)?.label}</Link><button type="button" aria-label="Сбросить фильтр автора" onClick={() => setSelectedAuthor('all')}><X className="w-3.5 h-3.5" /></button></span>}
          {(sortBy === 'oldest' || sortBy === 'title') && <span className="feed-filter-chip">{sortSelectOptions.find(o => o.value === sortBy)?.label}<button type="button" aria-label="Сбросить сортировку" onClick={() => setSortBy('newest')}><X className="w-3.5 h-3.5" /></button></span>}
          <button type="button" className="feed-clear-filters" onClick={resetFilters}>Сбросить всё</button>
        </div>}
      </div>

      {/* Main Content Area */}
      {isLoading || authLoading ? (
        <div aria-busy="true" aria-label="Загрузка публикаций" className="publication-feed">
          {[1, 2, 3, 4, 5, 6].map(i => <div key={i} className="publication-skeleton animate-pulse space-y-3"><div className="publication-skeleton__cover" /><div className="h-3 bg-surface-container w-32 max-w-full" /><div className="h-6 bg-surface-container w-full" /><div className="h-4 bg-surface-container w-1/2" /></div>)}
        </div>
      ) : error ? (
        <div className="bg-surface border border-error/30 rounded-xl p-8 text-center max-w-md mx-auto my-12">
          <p className="text-sm text-error font-medium mb-4">{error}</p>
          <Button variant="outline" size="sm" onClick={() => void loadArticles(true)} className="gap-2">
            <RefreshCw className="w-4 h-4" />
            Повторить попытку
          </Button>
        </div>
      ) : popularityMetric && articles.length > 0 && currentPopularity?.status !== 'ready' ? (
        <div className="feed-ranking-state" role="status" aria-live="polite" aria-busy={currentPopularity?.status !== 'error'}>
          {currentPopularity?.status === 'error' ? <><p className="text-sm text-error">{currentPopularity.error}</p><div className="flex flex-wrap gap-2"><Button variant="outline" size="sm" onClick={refreshRanking}>Повторить</Button><Button variant="ghost" size="sm" onClick={() => setSortBy('newest')}>Показать новые</Button></div></> : <><RefreshCw className="w-4 h-4 animate-spin text-secondary" /><p className="text-sm text-secondary">{popularityMetric === 'reactions' ? 'Собираем реакции' : 'Собираем обсуждения'}… {currentPopularity?.loaded ?? 0} / {articles.length}</p></>}
        </div>
      ) : filteredArticles.length === 0 ? (
        <div className="bg-surface border border-outline-variant rounded-xl p-12 text-center max-w-lg mx-auto my-12 space-y-4">
          <div className="w-12 h-12 rounded-full bg-surface-container flex items-center justify-center mx-auto text-secondary">
            <BookOpen className="w-6 h-6" />
          </div>
          <h3 className="text-lg font-bold text-on-surface">Статьи не найдены</h3>
          <p className="text-sm text-secondary leading-relaxed">
            {searchQuery || selectedAuthor !== 'all'
              ? 'По заданным параметрам поиска ничего не нашлось. Попробуйте сбросить фильтры.'
              : 'В редакции пока нет опубликованных статей.'}
          </p>
          {(searchQuery || selectedAuthor !== 'all') && (
            <Button
              variant="outline"
              size="sm"
              onClick={resetFilters}
            >
              Сбросить фильтры
            </Button>
          )}
        </div>
      ) : (
        <>
          <div className="feed-summary">
            <span>{searchQuery || selectedAuthor !== 'all' ? 'Результаты поиска' : popularityMetric === 'reactions' ? 'Больше всего реакций' : popularityMetric === 'comments' ? 'Самые обсуждаемые' : scope === 'published' ? 'Публикации' : 'Статьи'}</span>
            {popularityMetric && <button type="button" onClick={refreshRanking} className="feed-refresh-ranking" aria-label="Обновить рейтинг"><RefreshCw className="w-3.5 h-3.5" />Обновить</button>}
            <span role="status" aria-live="polite" aria-label={`Найдено статей: ${filteredArticles.length}`}>{filteredArticles.length}</span>
          </div>
          <div className={`publication-feed${showLead && paginatedArticles.length >= 3 ? ' publication-feed--mosaic' : ''}`} aria-label="Лента публикаций">
            {paginatedArticles.map((article, index) => (
              <ArticleCard
                key={article.id}
                article={article}
                variant={showLead && index === 0 ? 'lead' : 'feed'}
                activity={popularityMetric && currentPopularity?.status === 'ready' ? { metric: popularityMetric, count: scores[article.id] } : undefined}
              />
            ))}
          </div>

          <Pagination
            currentPage={currentPage}
            totalPages={totalPages}
            onPageChange={setCurrentPage}
          />
        </>
      )}
    </div>
  );
};
