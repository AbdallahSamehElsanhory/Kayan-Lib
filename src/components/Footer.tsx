'use client';

import React, { useEffect, useState } from 'react';
import { api } from '@/lib/api';
import { useApp } from './AppContext';

export interface OwnerContactInfo {
  name: string;
  phone: string;
  whatsapp: string;
  email: string;
}

function formatWaHref(num: string): string {
  const digits = String(num || '').replace(/\D/g, '');
  if (!digits) return '#';
  const intl = digits.startsWith('0') ? `2${digits}` : digits;
  return `https://wa.me/${intl}`;
}

export function Footer({ refreshTrigger = 0 }: { refreshTrigger?: number }) {
  const { t, lang, user } = useApp();
  const [ownerContact, setOwnerContact] = useState<OwnerContactInfo>({
    name: '',
    phone: '',
    whatsapp: '',
    email: '',
  });

  useEffect(() => {
    if (!user) return;
    api<OwnerContactInfo>('owner-contact')
      .then(res => setOwnerContact(res.data))
      .catch(() => {});
  }, [user, refreshTrigger]);

  const year = new Date().getFullYear();
  const hasOwnerInfo = Boolean(
    ownerContact.name || ownerContact.phone || ownerContact.whatsapp || ownerContact.email
  );

  return (
    <footer className="mt-auto border-t border-[var(--border)] bg-[var(--bg-section)]/65 no-print">
      <div className="max-w-[1440px] mx-auto px-4 sm:px-6 py-5">
        <div className="grid grid-cols-1 md:grid-cols-3 gap-6 items-start">
          {/* Branding */}
          <div className="flex flex-col gap-2.5">
            <a
              href="https://arcagency.tech"
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-3 w-fit group"
            >
              <img
                src="/images/arc-agency-logo.png"
                alt="ARC Agency"
                className="h-10 w-auto max-w-[110px] object-contain"
              />
              <span className="text-[13.5px] font-semibold text-[var(--text-main)] group-hover:text-[var(--primary)] transition-colors duration-150">
                {t('poweredByArc')}
              </span>
            </a>
            <a
              href="https://arcagency.tech"
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-2 text-[13px] text-[var(--primary-interactive)] hover:underline w-fit"
            >
              <i className="fa-solid fa-globe text-[12px]" aria-hidden="true" />
              <span>{t('contactWebsite')}: arcagency.tech</span>
            </a>
          </div>

          {/* Contact Admin (Library Owner) */}
          <div className="flex flex-col gap-2">
            <h4 className="text-[13.5px] font-semibold text-[var(--text-main)] pb-1.5 border-b border-[var(--border)] m-0">
              {t('contactAdmin')}
            </h4>
            {hasOwnerInfo ? (
              <div className="flex flex-col gap-1.5 text-[13px] text-[var(--text-secondary)]">
                {ownerContact.name ? (
                  <div className="flex items-center gap-2">
                    <i className="fa-regular fa-user w-4 text-[var(--primary)] text-[12px]" aria-hidden="true" />
                    <span>{t('contactName')}: {ownerContact.name}</span>
                  </div>
                ) : null}
                {ownerContact.phone ? (
                  <div className="flex items-center gap-2">
                    <i className="fa-solid fa-phone w-4 text-[var(--primary)] text-[12px]" aria-hidden="true" />
                    <a href={`tel:${ownerContact.phone}`} className="text-[var(--primary-interactive)] hover:underline ltr">
                      {ownerContact.phone}
                    </a>
                  </div>
                ) : null}
                {ownerContact.whatsapp ? (
                  <div className="flex items-center gap-2">
                    <i className="fa-brands fa-whatsapp w-4 text-[var(--primary)] text-[13px]" aria-hidden="true" />
                    <a
                      href={formatWaHref(ownerContact.whatsapp)}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="text-[var(--primary-interactive)] hover:underline ltr"
                    >
                      {ownerContact.whatsapp}
                    </a>
                  </div>
                ) : null}
                {ownerContact.email ? (
                  <div className="flex items-center gap-2">
                    <i className="fa-regular fa-envelope w-4 text-[var(--primary)] text-[12px]" aria-hidden="true" />
                    <a href={`mailto:${ownerContact.email}`} className="text-[var(--primary-interactive)] hover:underline ltr break-all">
                      {ownerContact.email}
                    </a>
                  </div>
                ) : null}
              </div>
            ) : (
              <p className="text-[12.5px] text-[var(--text-muted)] m-0">{t('noContactInfo')}</p>
            )}
          </div>

          {/* Technical Support (Fixed ARC Agency) */}
          <div className="flex flex-col gap-2">
            <h4 className="text-[13.5px] font-semibold text-[var(--text-main)] pb-1.5 border-b border-[var(--border)] m-0">
              {t('technicalSupport')}
            </h4>
            <div className="flex flex-col gap-1.5 text-[13px]">
              <div className="flex items-center gap-2">
                <i className="fa-brands fa-whatsapp w-4 text-[var(--primary)] text-[13px]" aria-hidden="true" />
                <a
                  href="https://wa.me/201026477287"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-[var(--primary-interactive)] hover:underline ltr"
                >
                  {t('contactWhatsapp')}: 01026477287
                </a>
              </div>
              <div className="flex items-center gap-2">
                <i className="fa-regular fa-envelope w-4 text-[var(--primary)] text-[12px]" aria-hidden="true" />
                <a
                  href="mailto:abdallah.sameh.elsanhory@gmail.com"
                  className="text-[var(--primary-interactive)] hover:underline ltr break-all"
                >
                  abdallah.sameh.elsanhory@gmail.com
                </a>
              </div>
              <div className="flex items-center gap-2">
                <i className="fa-solid fa-globe w-4 text-[var(--primary)] text-[12px]" aria-hidden="true" />
                <a
                  href="https://arcagency.tech"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-[var(--primary-interactive)] hover:underline"
                >
                  {t('contactWebsite')}: arcagency.tech
                </a>
              </div>
            </div>
          </div>
        </div>

        <div className="mt-4 pt-3 border-t border-[var(--border)] flex flex-col sm:flex-row items-center justify-between gap-2 text-[12px] text-[var(--text-muted)]">
          <span>
            {lang === 'ar'
              ? `${t('copyrightText')} — ${year}`
              : `${t('copyrightText')} ${year}`}
          </span>
          <span className="text-[var(--text-secondary)]">{t('appName')}</span>
        </div>
      </div>
    </footer>
  );
}
