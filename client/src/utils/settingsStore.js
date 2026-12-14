import { useEffect, useState } from 'react';
import { getSettings } from '../api/admin';

const DEFAULT_SETTINGS = {
    center_name: 'سنتر شاهين التعليمي',
    late_threshold_minutes: 10,
    absence_alert_minutes: 30,
    working_days: [0, 1, 2, 3, 4],
    currency: 'EGP',
    timezone: 'Africa/Cairo',
};

let currentSettings = { ...DEFAULT_SETTINGS };
let loaded = false;
let inflight = null;
const listeners = new Set();

function notify() {
    if (typeof document !== 'undefined' && currentSettings.center_name) {
        document.title = `${currentSettings.center_name} — نظام الإدارة`;
    }
    for (const listener of [...listeners]) {
        try {
            listener(currentSettings);
        } catch {
            // ignore listener errors
        }
    }
}

export function getCachedSettings() {
    return currentSettings;
}

export function getCachedCenterName() {
    return currentSettings.center_name || DEFAULT_SETTINGS.center_name;
}

export function setCenterSettings(next) {
    if (!next || typeof next !== 'object') return;
    currentSettings = {
        ...currentSettings,
        ...next,
        center_name:
            String(next.center_name || currentSettings.center_name).trim() ||
            DEFAULT_SETTINGS.center_name,
    };
    loaded = true;
    notify();
}

export async function loadCenterSettings({ force = false } = {}) {
    if (loaded && !force) return currentSettings;
    if (!inflight) {
        inflight = getSettings()
            .then((res) => {
                if (res?.data) {
                    setCenterSettings(res.data);
                }
                return currentSettings;
            })
            .catch(() => currentSettings)
            .finally(() => {
                inflight = null;
            });
    }
    return inflight;
}

export function useCenterSettings({ autoLoad = true } = {}) {
    const [settings, setSettings] = useState(currentSettings);

    useEffect(() => {
        const handler = (next) => setSettings(next);
        listeners.add(handler);
        if (autoLoad) {
            loadCenterSettings();
        }
        return () => {
            listeners.delete(handler);
        };
    }, [autoLoad]);

    return settings;
}
