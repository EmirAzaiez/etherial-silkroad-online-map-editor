'use client';

import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react';
import en from './locales/en.json';
import zh from './locales/zh.json';
import es from './locales/es.json';

export type Locale = 'en' | 'zh' | 'es';

const messages: Record<Locale, Record<string, any>> = { en, zh, es };

const LOCALE_COOKIE = 'locale';

function getStoredLocale(): Locale {
    if (typeof document === 'undefined') return 'en';
    const match = document.cookie.match(new RegExp(`(?:^|; )${LOCALE_COOKIE}=([^;]*)`));
    const value = match?.[1];
    if (value === 'zh' || value === 'es') return value as Locale;
    return 'en';
}

function storeLocale(locale: Locale) {
    document.cookie = `${LOCALE_COOKIE}=${locale};path=/;max-age=${60 * 60 * 24 * 365};SameSite=Lax`;
}

function resolve(obj: any, path: string): string {
    const parts = path.split('.');
    let current = obj;
    for (const part of parts) {
        if (current == null || typeof current !== 'object') return path;
        current = current[part];
    }
    return typeof current === 'string' ? current : path;
}

interface I18nContextValue {
    locale: Locale;
    setLocale: (locale: Locale) => void;
    t: (key: string, params?: Record<string, string | number>) => string;
}

const I18nContext = createContext<I18nContextValue>({
    locale: 'en',
    setLocale: () => {},
    t: (key) => key,
});

export function I18nProvider({ children }: { children: ReactNode }) {
    const [locale, setLocaleState] = useState<Locale>('en');

    useEffect(() => {
        setLocaleState(getStoredLocale());
    }, []);

    const setLocale = useCallback((next: Locale) => {
        setLocaleState(next);
        storeLocale(next);
    }, []);

    const t = useCallback(
        (key: string, params?: Record<string, string | number>) => {
            let value = resolve(messages[locale], key);
            if (params) {
                for (const [k, v] of Object.entries(params)) {
                    value = value.replaceAll(`{${k}}`, String(v));
                }
            }
            return value;
        },
        [locale],
    );

    return <I18nContext.Provider value={{ locale, setLocale, t }}>{children}</I18nContext.Provider>;
}

export function useT() {
    return useContext(I18nContext).t;
}

export function useLocale() {
    const { locale, setLocale } = useContext(I18nContext);
    return { locale, setLocale };
}
