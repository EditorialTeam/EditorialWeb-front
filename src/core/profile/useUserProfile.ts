import { useEffect, useState } from 'react';
import { userApi } from '../api/userApi';
import { UserProfile } from '../api/types';
import { USER_PROFILE_UPDATED_EVENT } from './profileEvents';

export function useUserProfile(accountId?: number, currentAccount = false): UserProfile | null {
  const [snapshot, setSnapshot] = useState<{ accountId: number; profile: UserProfile } | null>(null);

  useEffect(() => {
    if (!accountId) return;
    let active = true;
    let requestId = 0;
    const load = () => {
      const current = ++requestId;
      const update = (profile: UserProfile) => {
        if (active && current === requestId) setSnapshot({ accountId, profile });
      };
      const request = currentAccount ? userApi.getMe({ onUpdate: update }) : userApi.getById(accountId, { onUpdate: update });
      void request.then(update).catch(() => { /* Keep initials when the profile is unavailable. */ });
    };
    load();
    window.addEventListener(USER_PROFILE_UPDATED_EVENT, load);
    return () => { active = false; window.removeEventListener(USER_PROFILE_UPDATED_EVENT, load); };
  }, [accountId, currentAccount]);

  return snapshot && snapshot.accountId === accountId ? snapshot.profile : null;
}
