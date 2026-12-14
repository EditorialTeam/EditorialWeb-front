import { collectPages } from '@/core/api/pagination';
import React, { useState, useEffect, useCallback, useMemo } from 'react';
import { useNavigate, Link, useSearchParams } from 'react-router-dom';
import { useAuth } from '@/core/auth/AuthContext';
import { adminApi } from '@/core/api/adminApi';
import {
  AdminRoleFilter,
  AdminStatusFilter,
  buildAccountRoleMap,
  filterAdminAccounts,
  filterAdminProfiles,
} from '@/core/api/adminFilters';
import {
  AccountRole,
  AccountStatus,
  AdminAccountResponse,
  AdminUserProfileResponse,
} from '@/core/api/types';
import { Button } from '@/components/ui/Button';
import { Badge } from '@/components/ui/Badge';
import { Modal } from '@/components/ui/Modal';
import { ConfirmDialog } from '@/components/ui/ConfirmDialog';
import { Input } from '@/components/ui/Input';
import { Select, SelectOption } from '@/components/ui/Select';
import { Pagination } from '@/components/ui/Pagination';
import { AdminPredictionsTab } from './predictions/AdminPredictionsTab';
import {
  Users,
  UserCheck,
  Edit2,
  RefreshCw,
  Search,
  ExternalLink,
  ShieldCheck,
  Ban,
  X,
  Filter,
  Sparkles,
} from 'lucide-react';

const ADMIN_PAGE_SIZE = 20;

const ROLE_FILTER_OPTIONS: SelectOption[] = [
  { value: 'ALL', label: 'Все роли' },
  { value: 'USER', label: 'USER' },
  { value: 'AUTHOR', label: 'AUTHOR' },
  { value: 'EDITOR', label: 'EDITOR' },
  { value: 'ADMIN', label: 'ADMIN' },
];

const STATUS_FILTER_OPTIONS: SelectOption[] = [
  { value: 'ALL', label: 'Все статусы' },
  { value: 'ACTIVE', label: 'Активные' },
  { value: 'BANNED', label: 'Заблокированные' },
  { value: 'PENDING', label: 'Ожидающие' },
  { value: 'AWAIT_VERIFICATION', label: 'Ожидает подтверждения' },
];

const STATUS_BADGE: Record<AccountStatus, { label: string; className: string }> = {
  ACTIVE: {
    label: 'Активен',
    className: 'bg-emerald-50 dark:bg-emerald-950 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800',
  },
  BANNED: {
    label: 'Заблокирован',
    className: 'bg-error/10 text-error border border-error/20',
  },
  PENDING: {
    label: 'Ожидает',
    className: 'bg-amber-500/10 text-amber-700 dark:text-amber-300 border border-amber-500/20',
  },
  AWAIT_VERIFICATION: {
    label: 'Не подтверждён',
    className: 'bg-amber-500/10 text-amber-700 dark:text-amber-300 border border-amber-500/20',
  },
};

type AdminTab = 'accounts' | 'profiles' | 'predictions';

function parseAdminTab(value: string | null): AdminTab {
  if (value === 'profiles' || value === 'predictions') return value;
  return 'accounts';
}

export const AdminPanelPage: React.FC = () => {
  const { user, syncSession } = useAuth();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();

  const activeTab = parseAdminTab(searchParams.get('tab'));
  const setActiveTab = useCallback(
    (tab: AdminTab) => {
      const next = new URLSearchParams(searchParams);
      if (tab === 'accounts') next.delete('tab');
      else next.set('tab', tab);
      setSearchParams(next, { replace: true });
    },
    [searchParams, setSearchParams]
  );
  const [predictionsRefreshKey, setPredictionsRefreshKey] = useState(0);
  const [searchQuery, setSearchQuery] = useState('');
  const [roleFilter, setRoleFilter] = useState<AdminRoleFilter>('ALL');
  const [statusFilter, setStatusFilter] = useState<AdminStatusFilter>('ALL');

  const isFiltering =
    activeTab !== 'predictions' &&
    (searchQuery.trim().length > 0 ||
      roleFilter !== 'ALL' ||
      (activeTab === 'accounts' && statusFilter !== 'ALL'));

  // Accounts state
  const [accounts, setAccounts] = useState<AdminAccountResponse[]>([]);
  const [accountsPage, setAccountsPage] = useState(1);
  const [accountsTotalPages, setAccountsTotalPages] = useState(1);
  const [accountsTotal, setAccountsTotal] = useState(0);
  const [isLoadingAccounts, setIsLoadingAccounts] = useState(true);
  const [editAccountTarget, setEditAccountTarget] = useState<AdminAccountResponse | null>(null);
  const [editRole, setEditRole] = useState<AccountRole>('USER');
  const [editEmail, setEditEmail] = useState('');
  const [editUsername, setEditUsername] = useState('');
  const [isSavingAccount, setIsSavingAccount] = useState(false);
  const [accountModalError, setAccountModalError] = useState<string | null>(null);

  // Ban / Unban state
  const [moderationTarget, setModerationTarget] = useState<{
    account: AdminAccountResponse;
    action: 'ban' | 'unban';
  } | null>(null);
  const [isModeratingAccount, setIsModeratingAccount] = useState(false);

  // Profiles state
  const [profiles, setProfiles] = useState<AdminUserProfileResponse[]>([]);
  const [profilesPage, setProfilesPage] = useState(1);
  const [profilesTotalPages, setProfilesTotalPages] = useState(1);
  const [profilesTotal, setProfilesTotal] = useState(0);
  const [isLoadingProfiles, setIsLoadingProfiles] = useState(true);
  const [editProfileTarget, setEditProfileTarget] = useState<AdminUserProfileResponse | null>(null);
  const [editDisplayName, setEditDisplayName] = useState('');
  const [editBio, setEditBio] = useState('');
  const [isSavingProfile, setIsSavingProfile] = useState(false);
  const [profileModalError, setProfileModalError] = useState<string | null>(null);

  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const loadAccounts = useCallback(async (force = false) => {
    setIsLoadingAccounts(true);
    try {
      if (isFiltering) {
        const all = await collectPages((page) => adminApi.getAccounts(page, 100, { force }));
        setAccounts(all);
        setAccountsTotal(all.length);
      } else {
        const pageData = await adminApi.getAccounts(accountsPage - 1, ADMIN_PAGE_SIZE, { force });
        setAccounts(pageData.content);
        setAccountsTotalPages(Math.max(1, pageData.totalPages));
        setAccountsTotal(pageData.totalElements);
      }
    } catch (err: any) {
      console.error('Failed to load accounts:', err);
      setError(err.message || 'Ошибка загрузки учетных записей');
    } finally {
      setIsLoadingAccounts(false);
    }
  }, [accountsPage, isFiltering]);

  const loadProfiles = useCallback(async (force = false) => {
    setIsLoadingProfiles(true);
    try {
      if (isFiltering) {
        const all = await collectPages((page) => adminApi.getProfiles(page, 100, { force }));
        setProfiles(all);
        setProfilesTotal(all.length);
      } else {
        const pageData = await adminApi.getProfiles(profilesPage - 1, ADMIN_PAGE_SIZE, { force });
        setProfiles(pageData.content);
        setProfilesTotalPages(Math.max(1, pageData.totalPages));
        setProfilesTotal(pageData.totalElements);
      }
    } catch (err: any) {
      console.error('Failed to load profiles:', err);
      setError(err.message || 'Ошибка загрузки профилей');
    } finally {
      setIsLoadingProfiles(false);
    }
  }, [profilesPage, isFiltering]);

  useEffect(() => {
    if (user?.role !== 'ADMIN') {
      navigate('/');
      return;
    }
    void loadAccounts();
    void loadProfiles();
  }, [user?.role, navigate, loadAccounts, loadProfiles]);

  const handleEditAccountClick = async (acc: AdminAccountResponse) => {
    setError(null);
    setAccountModalError(null);
    try {
      acc = await adminApi.getAccountById(acc.accountId);
    } catch (err) {
      setError((err as Error).message);
      return;
    }
    setEditAccountTarget(acc);
    setEditRole(acc.role);
    setEditEmail(acc.email);
    setEditUsername(acc.username);
  };

  const handleSaveAccount = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editAccountTarget) return;

    setIsSavingAccount(true);
    setAccountModalError(null);
    try {
      await adminApi.patchAccount(editAccountTarget.accountId, {
        role: editRole,
        email: editEmail.trim(),
        username: editUsername.trim(),
      });
      const editedSelf = editAccountTarget.accountId === user?.accountId;
      setNotice(`Аккаунт #${editAccountTarget.accountId} (@${editUsername.trim()}) обновлён.`);
      setEditAccountTarget(null);
      await loadAccounts(true);
      if (editedSelf) {
        await syncSession({ force: true });
      }
    } catch (err: any) {
      setAccountModalError(err.message || 'Не удалось обновить аккаунт');
    } finally {
      setIsSavingAccount(false);
    }
  };

  const handleConfirmModeration = async () => {
    if (!moderationTarget) return;
    const { account, action } = moderationTarget;
    setIsModeratingAccount(true);
    setError(null);
    setNotice(null);
    try {
      if (action === 'ban') {
        await adminApi.banAccount(account.accountId);
        setNotice(`Аккаунт #${account.accountId} (@${account.username}) заблокирован.`);
      } else {
        await adminApi.unbanAccount(account.accountId);
        setNotice(`Аккаунт #${account.accountId} (@${account.username}) разблокирован.`);
      }
      setModerationTarget(null);
      await loadAccounts(true);
    } catch (err: any) {
      const apiErr = err as Error & { code?: string; status?: number };
      if (action === 'ban' && apiErr.code === 'ACCOUNT_STILL_PENDING') {
        setError('Нельзя заблокировать аккаунт, пока его профиль ещё создаётся (статус PENDING).');
      } else if (action === 'unban' && (apiErr.code === 'INVALID_ACCOUNT_STATUS' || apiErr.status === 409)) {
        setError('Аккаунт не находится в статусе блокировки.');
      } else {
        setError(apiErr.message || 'Не удалось изменить статус блокировки аккаунта.');
      }
      setModerationTarget(null);
    } finally {
      setIsModeratingAccount(false);
    }
  };

  const handleEditProfileClick = (prof: AdminUserProfileResponse) => {
    setProfileModalError(null);
    setEditProfileTarget(prof);
    setEditDisplayName(prof.displayName || '');
    setEditBio(prof.profileDescription || '');
  };

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editProfileTarget) return;

    setIsSavingProfile(true);
    setProfileModalError(null);
    try {
      await adminApi.patchProfile(editProfileTarget.accountId, {
        displayName: editDisplayName.trim(),
        profileDescription: editBio.trim(),
      });
      setNotice(`Профиль #${editProfileTarget.accountId} (@${editProfileTarget.username}) обновлён.`);
      setEditProfileTarget(null);
      await loadProfiles(true);
    } catch (err: any) {
      setProfileModalError(err.message || 'Не удалось обновить профиль');
    } finally {
      setIsSavingProfile(false);
    }
  };

  const resetFilters = () => {
    setSearchQuery('');
    setRoleFilter('ALL');
    setStatusFilter('ALL');
  };

  const roleByAccountId = useMemo(() => buildAccountRoleMap(accounts), [accounts]);

  const profileMap = useMemo(() => {
    const map = new Map<number, { displayName?: string | null; username?: string | null }>();
    for (const acc of accounts) {
      map.set(acc.accountId, { username: acc.username });
    }
    for (const prof of profiles) {
      map.set(prof.accountId, {
        displayName: prof.displayName,
        username: prof.username || map.get(prof.accountId)?.username,
      });
    }
    return map;
  }, [accounts, profiles]);

  const filteredAccounts = useMemo(
    () => filterAdminAccounts(accounts, searchQuery, roleFilter, statusFilter),
    [accounts, searchQuery, roleFilter, statusFilter]
  );

  const filteredProfiles = useMemo(
    () => filterAdminProfiles(profiles, searchQuery, roleFilter, roleByAccountId),
    [profiles, searchQuery, roleFilter, roleByAccountId]
  );

  return (
    <div className="space-y-8 animate-in fade-in duration-200">
      {/* Header */}
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 border-b border-outline-variant pb-6">
        <div>
          <div className="flex items-center gap-2 mb-1">
            <span className="text-xs uppercase font-bold tracking-wider text-secondary">
              Панель управления
            </span>
            <span className="px-2 py-0.5 rounded-full text-[11px] font-bold bg-primary/10 text-primary flex items-center gap-1">
              <ShieldCheck className="w-3.5 h-3.5" />
              Роль ADMIN
            </span>
          </div>
          <h1 className="text-3xl font-bold text-on-surface tracking-tight">
            Администраторская панель
          </h1>
          <p className="text-sm text-secondary mt-1">
            Управление учетными записями, ролями доступа, блокировками и профилями пользователей платформы.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <Link to="/editor/moderation">
            <Button variant="outline" size="sm">
              Очередь модерации
              <ExternalLink className="w-3 h-3 ml-1" />
            </Button>
          </Link>
          <Button
            variant="outline"
            size="sm"
            onClick={() => {
              setError(null);
              void loadAccounts(true);
              void loadProfiles(true);
              if (activeTab === 'predictions') {
                setPredictionsRefreshKey((k) => k + 1);
              }
            }}
          >
            <RefreshCw className="w-3.5 h-3.5 mr-1" />
            Обновить данные
          </Button>
        </div>
      </div>

      {/* Tabs */}
      <div className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-2 bg-surface-container p-1 rounded-xl w-fit">
            <button
              type="button"
              onClick={() => setActiveTab('accounts')}
              className={`flex items-center gap-2 px-4 py-2 rounded-lg text-xs font-semibold transition-colors ${
                activeTab === 'accounts'
                  ? 'bg-surface text-on-surface'
                  : 'text-secondary hover:text-on-surface'
              }`}
            >
              <Users className="w-4 h-4" />
              <span>Аккаунты и роли ({accountsTotal})</span>
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('profiles')}
              className={`flex items-center gap-2 px-4 py-2 rounded-lg text-xs font-semibold transition-colors ${
                activeTab === 'profiles'
                  ? 'bg-surface text-on-surface'
                  : 'text-secondary hover:text-on-surface'
              }`}
            >
              <UserCheck className="w-4 h-4" />
              <span>Профили пользователей ({profilesTotal})</span>
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('predictions')}
              className={`flex items-center gap-2 px-4 py-2 rounded-lg text-xs font-semibold transition-colors ${
                activeTab === 'predictions'
                  ? 'bg-surface text-on-surface'
                  : 'text-secondary hover:text-on-surface'
              }`}
            >
              <Sparkles className="w-4 h-4" />
              <span>Прогнозы ИИ</span>
            </button>
          </div>

          {isFiltering && (
            <div className="flex items-center gap-3 text-xs text-secondary">
              <span>
                Найдено:{' '}
                <strong className="text-on-surface">
                  {activeTab === 'accounts' ? filteredAccounts.length : filteredProfiles.length}
                </strong>{' '}
                из {activeTab === 'accounts' ? accountsTotal : profilesTotal}
              </span>
              <Button variant="ghost" size="sm" onClick={resetFilters} className="h-7 px-2 text-xs">
                <X className="w-3.5 h-3.5 mr-1" />
                Сбросить фильтры
              </Button>
            </div>
          )}
        </div>

        {/* Search & Filters Toolbar */}
        {activeTab !== 'predictions' && (
          <div className="grid grid-cols-1 sm:grid-cols-12 gap-3">
            <div className={`relative ${activeTab === 'accounts' ? 'sm:col-span-6' : 'sm:col-span-8'}`}>
              <Search className="w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2 text-secondary" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                aria-label="Поиск пользователей"
                placeholder={
                  activeTab === 'accounts'
                    ? 'Поиск по @username, email, роли или ID...'
                    : 'Поиск по @username, имени, описанию или ID...'
                }
                className="w-full h-10 pl-10 pr-9 text-sm rounded-xl border border-outline/70 bg-surface text-on-surface placeholder:text-on-surface-variant/60 focus:outline-none focus:border-primary focus:ring-1 focus:ring-primary transition-colors"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  aria-label="Очистить поиск"
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-secondary hover:text-on-surface"
                >
                  <X className="w-4 h-4" />
                </button>
              )}
            </div>

            <div className={activeTab === 'accounts' ? 'sm:col-span-3' : 'sm:col-span-4'}>
              <Select
                value={roleFilter}
                onChange={(val) => setRoleFilter(val as AdminRoleFilter)}
                options={ROLE_FILTER_OPTIONS}
                icon={<Filter className="w-3.5 h-3.5" />}
                placeholder="Все роли"
              />
            </div>

            {activeTab === 'accounts' && (
              <div className="sm:col-span-3">
                <Select
                  value={statusFilter}
                  onChange={(val) => setStatusFilter(val as AdminStatusFilter)}
                  options={STATUS_FILTER_OPTIONS}
                  placeholder="Все статусы"
                />
              </div>
            )}
          </div>
        )}
      </div>

      {notice && (
        <div
          role="status"
          className="flex items-center justify-between gap-3 p-4 rounded-xl bg-emerald-50 dark:bg-emerald-950 border border-emerald-200 dark:border-emerald-800 text-emerald-800 dark:text-emerald-200 text-xs"
        >
          <span>{notice}</span>
          <button
            type="button"
            onClick={() => setNotice(null)}
            aria-label="Закрыть уведомление"
            className="text-emerald-700 dark:text-emerald-300 hover:text-emerald-900 dark:hover:text-emerald-100"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {error && (
        <div
          role="alert"
          className="flex items-center justify-between gap-3 p-4 rounded-xl bg-error/10 border border-error/20 text-error text-xs"
        >
          <span>{error}</span>
          <button
            type="button"
            onClick={() => setError(null)}
            aria-label="Закрыть ошибку"
            className="text-error hover:opacity-80"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Tab 1: Accounts Table */}
      {activeTab === 'accounts' && (
        <div className="bg-surface rounded-xl border border-outline-variant overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-surface-container border-b border-outline-variant text-secondary font-semibold">
                <tr>
                  <th className="py-3 px-4">ID</th>
                  <th className="py-3 px-4">Имя пользователя</th>
                  <th className="py-3 px-4">Email</th>
                  <th className="py-3 px-4">Роль</th>
                  <th className="py-3 px-4">Статус</th>
                  <th className="py-3 px-4">Дата создания</th>
                  <th className="py-3 px-4 text-right">Действия</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-outline-variant">
                {isLoadingAccounts ? (
                  <tr>
                    <td colSpan={7} className="py-12 text-center text-secondary">
                      Загрузка учетных записей...
                    </td>
                  </tr>
                ) : filteredAccounts.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="py-12 text-center text-secondary">
                      Аккаунтов не найдено.
                    </td>
                  </tr>
                ) : (
                  filteredAccounts.map((acc) => {
                    const isSelf = acc.accountId === user?.accountId;
                    const statusBadge = acc.status ? STATUS_BADGE[acc.status] : null;

                    return (
                      <tr key={acc.accountId} className="hover:bg-surface-container/50 transition-colors">
                        <td className="py-3.5 px-4 font-mono font-bold text-secondary">
                          #{acc.accountId}
                        </td>
                        <td className="py-3.5 px-4 font-semibold text-on-surface">
                          <div className="flex items-center gap-2">
                            <span>@{acc.username}</span>
                            {isSelf && <Badge variant="outline">Вы</Badge>}
                          </div>
                        </td>
                        <td className="py-3.5 px-4 text-secondary">{acc.email}</td>
                        <td className="py-3.5 px-4">
                          <Badge variant="role">{acc.role}</Badge>
                        </td>
                        <td className="py-3.5 px-4">
                          {statusBadge ? (
                            <Badge className={statusBadge.className}>{statusBadge.label}</Badge>
                          ) : (
                            <span className="text-secondary">—</span>
                          )}
                        </td>
                        <td className="py-3.5 px-4 text-secondary">
                          {new Date(acc.createdAt).toLocaleDateString('ru-RU')}
                        </td>
                        <td className="py-3.5 px-4 text-right">
                          <div className="inline-flex items-center justify-end gap-1">
                            <Button
                              variant="ghost"
                              size="sm"
                              onClick={() => handleEditAccountClick(acc)}
                              title="Изменить роль или данные"
                            >
                              <Edit2 className="w-3.5 h-3.5 mr-1" />
                              Править
                            </Button>

                            {!isSelf && acc.status === 'BANNED' && (
                              <Button
                                variant="ghost"
                                size="sm"
                                onClick={() => setModerationTarget({ account: acc, action: 'unban' })}
                                className="text-emerald-700 dark:text-emerald-300 hover:bg-emerald-50 dark:hover:bg-emerald-950"
                                title="Разблокировать аккаунт"
                              >
                                <ShieldCheck className="w-3.5 h-3.5 mr-1" />
                                Разблокировать
                              </Button>
                            )}

                            {!isSelf && acc.status !== 'BANNED' && (
                              <Button
                                variant="ghost"
                                size="sm"
                                disabled={acc.status === 'PENDING' || acc.status === 'AWAIT_VERIFICATION'}
                                onClick={() => setModerationTarget({ account: acc, action: 'ban' })}
                                className="text-error hover:bg-error/10"
                                title={
                                  acc.status === 'PENDING' || acc.status === 'AWAIT_VERIFICATION'
                                    ? 'Нельзя заблокировать неподтверждённый аккаунт'
                                    : 'Заблокировать аккаунт'
                                }
                              >
                                <Ban className="w-3.5 h-3.5 mr-1" />
                                Заблокировать
                              </Button>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
          {!isFiltering && (
            <Pagination
              currentPage={accountsPage}
              totalPages={accountsTotalPages}
              onPageChange={setAccountsPage}
              disabled={isLoadingAccounts}
              className="px-4 py-4 border-t border-outline-variant pt-4"
            />
          )}
        </div>
      )}

      {/* Tab 2: Profiles Table */}
      {activeTab === 'profiles' && (
        <div className="bg-surface rounded-xl border border-outline-variant overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-surface-container border-b border-outline-variant text-secondary font-semibold">
                <tr>
                  <th className="py-3 px-4">ID Аккаунта</th>
                  <th className="py-3 px-4">Тег (@username)</th>
                  <th className="py-3 px-4">Роль</th>
                  <th className="py-3 px-4">Отображаемое имя</th>
                  <th className="py-3 px-4">Описание профиля</th>
                  <th className="py-3 px-4">Дата создания</th>
                  <th className="py-3 px-4 text-right">Действия</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-outline-variant">
                {isLoadingProfiles ? (
                  <tr>
                    <td colSpan={7} className="py-12 text-center text-secondary">
                      Загрузка профилей...
                    </td>
                  </tr>
                ) : filteredProfiles.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="py-12 text-center text-secondary">
                      Профилей не найдено.
                    </td>
                  </tr>
                ) : (
                  filteredProfiles.map((prof) => {
                    const role = roleByAccountId.get(prof.accountId);
                    return (
                      <tr key={prof.accountId} className="hover:bg-surface-container/50 transition-colors">
                        <td className="py-3.5 px-4 font-mono font-bold text-secondary">
                          #{prof.accountId}
                        </td>
                        <td className="py-3.5 px-4 font-semibold text-on-surface">
                          @{prof.username}
                        </td>
                        <td className="py-3.5 px-4">
                          {role ? <Badge variant="role">{role}</Badge> : <span className="text-secondary">—</span>}
                        </td>
                        <td className="py-3.5 px-4 text-on-surface">
                          {prof.displayName || <span className="text-secondary italic">Не указано</span>}
                        </td>
                        <td className="py-3.5 px-4 text-secondary max-w-xs truncate">
                          {prof.profileDescription || <span className="italic">Пусто</span>}
                        </td>
                        <td className="py-3.5 px-4 text-secondary">
                          {new Date(prof.createdAt).toLocaleDateString('ru-RU')}
                        </td>
                        <td className="py-3.5 px-4 text-right">
                          <Button
                            variant="ghost"
                            size="sm"
                            onClick={() => handleEditProfileClick(prof)}
                            title="Редактировать имя или описание"
                          >
                            <Edit2 className="w-3.5 h-3.5 mr-1" />
                            Править
                          </Button>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
          {!isFiltering && (
            <Pagination
              currentPage={profilesPage}
              totalPages={profilesTotalPages}
              onPageChange={setProfilesPage}
              disabled={isLoadingProfiles}
              className="px-4 py-4 border-t border-outline-variant pt-4"
            />
          )}
        </div>
      )}

      {/* Tab 3: AI Predictions */}
      {activeTab === 'predictions' && (
        <AdminPredictionsTab
          profileMap={profileMap}
          refreshKey={predictionsRefreshKey}
        />
      )}

      {/* Edit Account Modal */}
      {editAccountTarget && (
        <Modal
          isOpen={Boolean(editAccountTarget)}
          onClose={() => {
            if (!isSavingAccount) {
              setEditAccountTarget(null);
              setAccountModalError(null);
            }
          }}
          title={`Редактирование аккаунта #${editAccountTarget.accountId}`}
          maxWidth="md"
        >
          <form onSubmit={handleSaveAccount} className="space-y-4">
            <Input
              label="Имя пользователя (username)"
              value={editUsername}
              onChange={(e) => setEditUsername(e.target.value)}
              required
            />

            <Input
              label="Email"
              type="email"
              value={editEmail}
              onChange={(e) => setEditEmail(e.target.value)}
              required
            />

            <div className="space-y-1.5">
              <label className="block text-xs font-semibold text-on-surface">
                Роль учетной записи (AccountRole)
              </label>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                {(['USER', 'AUTHOR', 'EDITOR', 'ADMIN'] as AccountRole[]).map((r) => (
                  <button
                    key={r}
                    type="button"
                    onClick={() => setEditRole(r)}
                    className={`py-2 px-3 rounded-xl border text-xs font-semibold transition-colors ${
                      editRole === r
                        ? 'bg-primary text-on-primary border-primary'
                        : 'bg-surface hover:bg-surface-container border-outline-variant text-secondary'
                    }`}
                  >
                    {r}
                  </button>
                ))}
              </div>
              <p className="text-[11px] text-secondary pt-1">
                Новая роль автоматически применится у пользователя при обновлении сессии.
              </p>
            </div>

            {accountModalError && (
              <p role="alert" className="text-xs text-error">
                {accountModalError}
              </p>
            )}

            <div className="flex items-center justify-end gap-3 pt-3 border-t border-outline-variant">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => {
                  setEditAccountTarget(null);
                  setAccountModalError(null);
                }}
                disabled={isSavingAccount}
              >
                Отмена
              </Button>
              <Button type="submit" size="sm" disabled={isSavingAccount}>
                {isSavingAccount ? 'Сохранение...' : 'Сохранить изменения'}
              </Button>
            </div>
          </form>
        </Modal>
      )}

      {/* Edit Profile Modal */}
      {editProfileTarget && (
        <Modal
          isOpen={Boolean(editProfileTarget)}
          onClose={() => {
            if (!isSavingProfile) {
              setEditProfileTarget(null);
              setProfileModalError(null);
            }
          }}
          title={`Профиль аккаунта #${editProfileTarget.accountId} (@${editProfileTarget.username})`}
          maxWidth="md"
        >
          <form onSubmit={handleSaveProfile} className="space-y-4">
            <Input
              label="Отображаемое имя (displayName)"
              value={editDisplayName}
              onChange={(e) => setEditDisplayName(e.target.value)}
              placeholder="Иван Иванов"
            />

            <div className="space-y-1.5">
              <label htmlFor="admin-bio" className="block text-xs font-semibold text-on-surface">
                Описание профиля (profileDescription)
              </label>
              <textarea
                id="admin-bio"
                value={editBio}
                onChange={(e) => setEditBio(e.target.value)}
                placeholder="Краткое описание биографии или профессиональных интересов..."
                rows={3}
                maxLength={500}
                className="w-full px-3.5 py-2.5 text-xs rounded-xl border border-outline/70 bg-surface text-on-surface focus:outline-none focus:border-primary focus:ring-1 focus:ring-primary leading-relaxed"
              />
            </div>

            {profileModalError && (
              <p role="alert" className="text-xs text-error">
                {profileModalError}
              </p>
            )}

            <div className="flex items-center justify-end gap-3 pt-3 border-t border-outline-variant">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => {
                  setEditProfileTarget(null);
                  setProfileModalError(null);
                }}
                disabled={isSavingProfile}
              >
                Отмена
              </Button>
              <Button type="submit" size="sm" disabled={isSavingProfile}>
                {isSavingProfile ? 'Сохранение...' : 'Сохранить профиль'}
              </Button>
            </div>
          </form>
        </Modal>
      )}

      {/* Ban / Unban Confirmation Dialog */}
      <ConfirmDialog
        isOpen={Boolean(moderationTarget)}
        onClose={() => setModerationTarget(null)}
        onConfirm={() => void handleConfirmModeration()}
        title={
          moderationTarget?.action === 'ban'
            ? 'Блокировка пользователя'
            : 'Разблокировка пользователя'
        }
        description={
          moderationTarget?.action === 'ban'
            ? `Заблокировать аккаунт @${moderationTarget.account.username} (#${moderationTarget.account.accountId})? Вход в систему будет запрещён, а активные refresh-токены будут отозваны.`
            : `Разблокировать аккаунт @${moderationTarget?.account.username} (#${moderationTarget?.account.accountId})? Пользователь снова сможет входить в систему.`
        }
        confirmLabel={moderationTarget?.action === 'ban' ? 'Заблокировать' : 'Разблокировать'}
        confirmVariant={moderationTarget?.action === 'ban' ? 'danger' : 'primary'}
        isLoading={isModeratingAccount}
      />
    </div>
  );
};
