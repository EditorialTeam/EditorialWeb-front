import React from 'react';
import { renderToString } from 'react-dom/server';
import { AuthProvider, useAuth } from '../../src/core/auth/AuthContext';
export { apiCache } from '../../src/core/api/apiCache';

export function getPasswordResetAction() {
  let action: ReturnType<typeof useAuth>['resetPassword'] | undefined;
  function CaptureAction() {
    action = useAuth().resetPassword;
    return null;
  }
  renderToString(<AuthProvider><CaptureAction /></AuthProvider>);
  if (!action) throw new Error('Password reset action was not provided');
  return action;
}
