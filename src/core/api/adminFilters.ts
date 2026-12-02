import { AccountRole, AccountStatus, AdminAccountResponse, AdminUserProfileResponse } from './types';

export type AdminRoleFilter = AccountRole | 'ALL';
export type AdminStatusFilter = AccountStatus | 'ALL';

export function buildAccountRoleMap(accounts: AdminAccountResponse[]): Map<number, AccountRole> {
  const map = new Map<number, AccountRole>();
  for (const account of accounts) {
    map.set(account.accountId, account.role);
  }
  return map;
}

export function filterAdminAccounts(
  accounts: AdminAccountResponse[],
  query: string,
  roleFilter: AdminRoleFilter,
  statusFilter: AdminStatusFilter = 'ALL'
): AdminAccountResponse[] {
  const q = query.toLowerCase().trim();
  return accounts.filter((a) => {
    if (roleFilter !== 'ALL' && a.role !== roleFilter) return false;
    if (statusFilter !== 'ALL' && a.status !== statusFilter) return false;
    if (!q) return true;
    return (
      a.username.toLowerCase().includes(q) ||
      a.email.toLowerCase().includes(q) ||
      String(a.accountId).includes(q) ||
      a.role.toLowerCase().includes(q)
    );
  });
}

export function filterAdminProfiles(
  profiles: AdminUserProfileResponse[],
  query: string,
  roleFilter: AdminRoleFilter,
  roleByAccountId: ReadonlyMap<number, AccountRole>
): AdminUserProfileResponse[] {
  const q = query.toLowerCase().trim();
  return profiles.filter((p) => {
    const role = roleByAccountId.get(p.accountId);
    if (roleFilter !== 'ALL' && role !== roleFilter) return false;
    if (!q) return true;
    return (
      p.username.toLowerCase().includes(q) ||
      (p.displayName ? p.displayName.toLowerCase().includes(q) : false) ||
      (p.profileDescription ? p.profileDescription.toLowerCase().includes(q) : false) ||
      String(p.accountId).includes(q) ||
      (role ? role.toLowerCase().includes(q) : false)
    );
  });
}
