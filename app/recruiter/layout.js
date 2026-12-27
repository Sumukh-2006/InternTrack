'use client';

import React, { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import AppShell from '../../components/AppShell';
import EmptyState from '../../components/EmptyState';

export default function RecruiterLayout({ children }) {
  const router = useRouter();
  const [user, setUser] = useState(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    fetch('/api/auth/me')
      .then((res) => res.json())
      .then((data) => {
        if (!data.authenticated || data.user.role !== 'recruiter') {
          router.push('/login');
        } else {
          setUser(data.user);
          setLoading(false);
        }
      })
      .catch(() => router.push('/login'));
  }, [router]);

  const handleLogout = async () => {
    await fetch('/api/auth/logout', { method: 'POST' });
    router.push('/login');
  };

  if (loading) {
    return (
      <div
        style={{
          minHeight: '100vh',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          backgroundColor: 'var(--bg)',
        }}
      >
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: '10px',
            fontFamily: 'var(--font-mono), monospace',
            fontSize: '0.82rem',
            color: 'var(--ink-muted)',
            textTransform: 'uppercase',
            letterSpacing: '0.06em',
          }}
        >
          <span className="indicator-dot" /> Loading Recruiter Console...
        </div>
      </div>
    );
  }

  return (
    <AppShell
      role="recruiter"
      user={{
        ...user,
        fullName: user?.company_name ? `${user.company_name} (${user.designation || 'Recruiter'})` : user?.email,
      }}
      onLogout={handleLogout}
    >
      {user.approved ? children : (
        <EmptyState
          title="Waiting for placement cell approval"
          description={`Your request to join ${user.company_name} has been sent. You can manage postings and applicants once the placement cell approves it.`}
        />
      )}
    </AppShell>
  );
}
