import React, { useEffect } from 'react';
import { Navigate, Outlet, useLocation } from 'react-router-dom';
import { useAuth } from '@/core/auth/AuthContext';
import { Header } from './Header';
import { Footer } from './Footer';

export const MainLayout: React.FC = () => {
  const { isAuthenticated, authNotice, syncSession } = useAuth();
  const location = useLocation();

  useEffect(() => {
    if (!isAuthenticated) return;
    void syncSession({ maxAgeMs: 5_000 });
  }, [location.pathname, isAuthenticated, syncSession]);

  if (authNotice === 'banned') {
    return <Navigate to="/auth" replace />;
  }

  return (
    <div className="min-h-screen flex flex-col bg-background text-on-surface antialiased">
      <Header />
      <main className="flex-1 w-full max-w-6xl mx-auto px-4 sm:px-6 py-6 sm:py-8">
        <Outlet />
      </main>
      <Footer />
    </div>
  );
};
