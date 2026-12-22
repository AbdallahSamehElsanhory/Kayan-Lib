'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { api } from '@/lib/api';
import { useApp } from '@/components/AppContext';
import { AppShell } from '@/components/AppShell';
import { DataTable } from '@/components/Table';
import { Card, LoadingState, Modal, StatusBadge, btnDanger, btnPrimary, btnSecondary, btnSuccess, inputCls } from '@/components/UI';

export default function UsersPage() {
  const { user, t, toast } = useApp();
  const [users, setUsers] = useState<any[]>([]);
  const [teachers, setTeachers] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);

  // Create Modal
  const [open, setOpen] = useState(false);
  const [username, setUsername] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [password, setPassword] = useState('');
  const [role, setRole] = useState<'STAFF' | 'TEACHER' | 'OWNER'>('STAFF');
  const [teacherId, setTeacherId] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);

  // Reset Password Modal
  const [pwUser, setPwUser] = useState<any>(null);
  const [newPw, setNewPw] = useState('');

  const load = useCallback(() => {
    if (!user) return;
    setLoading(true);
    Promise.all([api<any[]>('users'), api<any[]>('teachers?pageSize=200')])
      .then(([uRes, tRes]) => {
        setUsers(uRes.data || []);
        setTeachers(tRes.data || []);
      })
      .catch((e: any) => toast(e.message, 'error'))
      .finally(() => setLoading(false));
  }, [user, toast]);

  useEffect(() => {
    load();
  }, [load]);

  const submitUser = async (e: React.FormEvent) => {
    e.preventDefault();
    setErr('');
    setBusy(true);
    try {
      await api('users', {
        body: {
          username,
          displayName: displayName || undefined,
          password,
          role,
          teacherId: role === 'TEACHER' ? teacherId : undefined,
        },
        key: crypto.randomUUID(),
      });
      setOpen(false);
      setUsername('');
      setDisplayName('');
      setPassword('');
      toast(t('savedOk'), 'success');
      load();
    } catch (e: any) {
      setErr(e.message);
    } finally {
      setBusy(false);
    }
  };

  const submitResetPw = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!pwUser) return;
    try {
      await api(`users/${pwUser.id}/reset-password`, { body: { password: newPw }, key: crypto.randomUUID() });
      setPwUser(null);
      setNewPw('');
      toast(t('updatedOk'), 'success');
    } catch (e: any) {
      toast(e.message, 'error');
    }
  };

  const toggleActive = async (u: any) => {
    try {
      await api(`users/${u.id}/${u.is_active ? 'deactivate' : 'reactivate'}`, {
        method: 'POST',
        key: crypto.randomUUID(),
      });
      toast(t('updatedOk'), 'success');
      load();
    } catch (e: any) {
      toast(e.message, 'error');
    }
  };

  return (
    <AppShell onRefresh={load}>
      <Card>
        <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
          <p className="text-[13px] text-[var(--text-secondary)] m-0">{t('subUsers')}</p>
          <button type="button" onClick={() => { setErr(''); setOpen(true); }} className={btnPrimary}>
            <i className="fa-solid fa-user-plus" aria-hidden="true" />
            <span>{t('navUsers')}</span>
          </button>
        </div>

        {loading ? (
          <LoadingState />
        ) : (
          <DataTable
            columns={[t('username'), t('contactName'), t('status'), t('navTeachers'), t('active'), '']}
            rows={users.map(u => [
              <strong key={`u-${u.id}`}>{u.username}</strong>,
              u.display_name || '—',
              <StatusBadge
                key={`r-${u.id}`}
                code={u.role === 'OWNER' ? 'CONFIRMED' : u.role === 'TEACHER' ? 'PENDING' : 'PAID'}
                label={u.role === 'OWNER' ? t('roleOwner') : u.role === 'TEACHER' ? t('roleTeacher') : t('roleStaff')}
              />,
              u.teacher_name || '—',
              <StatusBadge key={`a-${u.id}`} code={u.is_active ? 'PAID' : 'CANCELLED'} label={u.is_active ? t('active') : t('inactive')} />,
              <div key={`act-${u.id}`} className="flex items-center gap-1.5">
                <button type="button" onClick={() => { setPwUser(u); setNewPw(''); }} className={`${btnSecondary} !py-1 !px-2.5 !text-[12px]`}>
                  {t('changePassword')}
                </button>
                {u.username !== user?.username ? (
                  <button
                    type="button"
                    onClick={() => toggleActive(u)}
                    className={`${u.is_active ? btnDanger : btnSuccess} !py-1 !px-2.5 !text-[12px]`}
                  >
                    {u.is_active ? t('deactivate') : t('activate')}
                  </button>
                ) : null}
              </div>,
            ])}
          />
        )}
      </Card>

      <Modal open={open} title={t('navUsers')} onClose={() => setOpen(false)}>
        <form onSubmit={submitUser} className="flex flex-col gap-3.5">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="flex flex-col gap-1">
              <label className="text-[13px] font-medium">{t('username')}</label>
              <input type="text" required value={username} onChange={e => setUsername(e.target.value)} className={inputCls} />
            </div>
            <div className="flex flex-col gap-1">
              <label className="text-[13px] font-medium">{t('contactName')}</label>
              <input type="text" value={displayName} onChange={e => setDisplayName(e.target.value)} className={inputCls} />
            </div>
            <div className="flex flex-col gap-1">
              <label className="text-[13px] font-medium">{t('newPassword')}</label>
              <input type="password" required value={password} onChange={e => setPassword(e.target.value)} className={inputCls} />
            </div>
            <div className="flex flex-col gap-1">
              <label className="text-[13px] font-medium">{t('status')}</label>
              <select value={role} onChange={e => setRole(e.target.value as any)} className={inputCls}>
                <option value="STAFF">{t('roleStaff')}</option>
                <option value="TEACHER">{t('roleTeacher')}</option>
                <option value="OWNER">{t('roleOwner')}</option>
              </select>
            </div>
            {role === 'TEACHER' ? (
              <div className="flex flex-col gap-1 sm:col-span-2">
                <label className="text-[13px] font-medium">{t('navTeachers')}</label>
                <select required value={teacherId} onChange={e => setTeacherId(e.target.value)} className={inputCls}>
                  <option value="">{t('chooseTeacher')}</option>
                  {teachers.map(tr => <option key={tr.id} value={tr.id}>{tr.name}</option>)}
                </select>
              </div>
            ) : null}
          </div>
          {err ? <div className="px-3 py-2 rounded-[8px] text-[13px] bg-[var(--status-error-bg)] text-[var(--status-error)]">{err}</div> : null}
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setOpen(false)} className={btnSecondary}>{t('cancelAction')}</button>
            <button type="submit" disabled={busy} className={btnPrimary}>{t('save')}</button>
          </div>
        </form>
      </Modal>

      <Modal open={Boolean(pwUser)} title={pwUser ? `${t('changePassword')}: ${pwUser.username}` : ''} onClose={() => setPwUser(null)}>
        <form onSubmit={submitResetPw} className="flex flex-col gap-3">
          <div className="flex flex-col gap-1">
            <label className="text-[13px] font-medium">{t('newPassword')}</label>
            <input type="password" required value={newPw} onChange={e => setNewPw(e.target.value)} className={inputCls} />
          </div>
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setPwUser(null)} className={btnSecondary}>{t('cancelAction')}</button>
            <button type="submit" className={btnPrimary}>{t('saveChanges')}</button>
          </div>
        </form>
      </Modal>
    </AppShell>
  );
}
