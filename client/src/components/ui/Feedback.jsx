import { AlertCircle, AlertTriangle, CheckCircle2, Info, Loader2 } from 'lucide-react';

/**
 * Consistent accessible loading indicator (replaces raw floating "جاري التحميل..." text).
 */
export function LoadingState({ label = 'جاري التحميل...', compact = false, className = '' }) {
    return (
        <div
            role="status"
            aria-live="polite"
            className={`flex items-center justify-center gap-2.5 text-sm font-medium text-ink-600 ${
                compact
                    ? 'py-6'
                    : 'rounded-xl border border-surface-border bg-surface-card px-6 py-12 shadow-xs'
            } ${className}`}
        >
            <Loader2 className="h-5 w-5 animate-spin text-brand-600 shrink-0" aria-hidden="true" />
            <span>{label}</span>
        </div>
    );
}

const ALERT_VARIANTS = {
    error: {
        classes: 'border-status-due/30 bg-status-due-bg text-status-due-text',
        Icon: AlertCircle,
        role: 'alert',
    },
    success: {
        classes: 'border-status-paid/30 bg-status-paid-bg text-status-paid-text',
        Icon: CheckCircle2,
        role: 'status',
    },
    warning: {
        classes: 'border-status-late/30 bg-status-late-bg text-status-late-text',
        Icon: AlertTriangle,
        role: 'alert',
    },
    info: {
        classes: 'border-status-info/30 bg-status-info-bg text-status-info-text',
        Icon: Info,
        role: 'status',
    },
};

/**
 * Accessible status/feedback banner pairing color + icon + clear Arabic text (NFR-USE-02).
 */
export function Alert({ variant = 'error', children, className = '' }) {
    if (!children) return null;
    const { classes, Icon, role } = ALERT_VARIANTS[variant] || ALERT_VARIANTS.info;
    return (
        <div
            role={role}
            aria-live={role === 'alert' ? 'assertive' : 'polite'}
            className={`flex items-start gap-2.5 rounded-xl border px-4 py-3 text-sm font-medium ${classes} ${className}`}
        >
            <Icon className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
            <div className="min-w-0 flex-1">{children}</div>
        </div>
    );
}
