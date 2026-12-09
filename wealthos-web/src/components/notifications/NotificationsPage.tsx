import { useState } from 'react';
import { useData } from '../../hooks/useData';
import { Bell, CheckCheck } from 'lucide-react';
import { format } from 'date-fns';

const CATEGORY_ICONS: Record<string, string> = {
  CHECK_IN: '📝',
  BILL: '🧾',
  BUDGET: '📊',
  GOAL: '🎯',
  BACKUP: '☁️',
  SECURITY: '🔒',
  SYSTEM: '⚙️',
};

export function NotificationsPage() {
  const { notifications, markNotificationRead, markAllNotificationsRead } = useData();
  const [filter, setFilter] = useState<'all' | 'unread'>('all');

  const filtered = filter === 'unread' ? notifications.filter(n => !n.read) : notifications;
  const unreadCount = notifications.filter(n => !n.read).length;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
      {/* Header */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 12 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
          <div>
            <h1 style={{ fontFamily: 'var(--font-outfit)', fontSize: '1.65rem', fontWeight: 800, letterSpacing: '-0.02em', color: 'var(--text-primary)' }}>
              Notifications
            </h1>
            <p style={{ fontSize: '0.84rem', color: 'var(--text-secondary)', marginTop: 2 }}>
              Budget alerts, recurring reminders, and vault activity
            </p>
          </div>
          {unreadCount > 0 && (
            <span className="badge badge-rose">{unreadCount} unread</span>
          )}
        </div>

        {unreadCount > 0 && (
          <button type="button" className="btn btn-secondary btn-sm" onClick={markAllNotificationsRead}>
            <CheckCheck size={14} /> Mark All Read
          </button>
        )}
      </div>

      {/* Filter Pills */}
      <div style={{ display: 'flex', gap: 4, background: 'var(--bg-card)', padding: 4, borderRadius: 'var(--radius-pill)', border: '1px solid var(--border-color)', width: 'fit-content' }}>
        <button
          type="button"
          onClick={() => setFilter('all')}
          className={`btn btn-xs ${filter === 'all' ? 'btn-primary' : 'btn-ghost'}`}
          style={{ borderRadius: 'var(--radius-pill)', border: 'none', padding: '6px 14px' }}
        >
          All ({notifications.length})
        </button>
        <button
          type="button"
          onClick={() => setFilter('unread')}
          className={`btn btn-xs ${filter === 'unread' ? 'btn-primary' : 'btn-ghost'}`}
          style={{ borderRadius: 'var(--radius-pill)', border: 'none', padding: '6px 14px' }}
        >
          Unread ({unreadCount})
        </button>
      </div>

      {/* Notification Stream */}
      <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
        {filtered.map(notif => (
          <div
            key={notif.id}
            className="fintech-card"
            style={{
              padding: '15px 18px',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: 14,
              borderLeft: notif.read ? '1px solid var(--border-color)' : '3px solid var(--accent-primary)',
              background: notif.read ? 'var(--bg-card)' : 'var(--bg-elevated)',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: 14, minWidth: 0 }}>
              <div
                style={{
                  width: 42,
                  height: 42,
                  borderRadius: 12,
                  background: 'var(--bg-secondary)',
                  border: '1px solid var(--border-subtle)',
                  fontSize: '1.2rem',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  flexShrink: 0,
                }}
              >
                {CATEGORY_ICONS[notif.category] || '🔔'}
              </div>
              <div style={{ minWidth: 0 }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                  <span style={{ fontWeight: 700, fontSize: '0.94rem', color: 'var(--text-primary)' }}>{notif.title}</span>
                  {!notif.read && <span className="badge badge-purple">NEW</span>}
                </div>
                <div style={{ fontSize: '0.83rem', color: 'var(--text-secondary)', marginTop: 3 }}>{notif.message}</div>
                <div style={{ fontSize: '0.72rem', color: 'var(--text-tertiary)', marginTop: 4 }}>
                  {format(new Date(notif.created_at), 'MMM d, yyyy · h:mm a')}
                </div>
              </div>
            </div>

            {!notif.read && (
              <button
                type="button"
                className="btn btn-secondary btn-xs"
                onClick={() => markNotificationRead(notif.id)}
                style={{ flexShrink: 0 }}
              >
                Mark Read
              </button>
            )}
          </div>
        ))}

        {filtered.length === 0 && (
          <div className="fintech-card" style={{ textAlign: 'center', padding: '56px 20px', color: 'var(--text-tertiary)' }}>
            <Bell size={32} style={{ margin: '0 auto 12px auto', color: 'var(--accent-primary)', opacity: 0.55 }} />
            <div style={{ fontFamily: 'var(--font-outfit)', fontSize: '1.1rem', fontWeight: 700, color: 'var(--text-primary)' }}>
              All Caught Up
            </div>
            <p style={{ fontSize: '0.84rem', marginTop: 4 }}>No notifications pending in your inbox.</p>
          </div>
        )}
      </div>
    </div>
  );
}
