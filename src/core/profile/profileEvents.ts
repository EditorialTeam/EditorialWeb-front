export const USER_PROFILE_UPDATED_EVENT = 'editorial_user_profile_updated';

export function notifyUserProfileUpdated(): void {
  window.dispatchEvent(new Event(USER_PROFILE_UPDATED_EVENT));
}
