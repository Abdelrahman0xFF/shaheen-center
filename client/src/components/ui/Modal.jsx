import { useEffect, useId } from 'react';
import { X } from 'lucide-react';

/**
 * Shared accessible modal. Unmounts when closed, releases body scroll lock,
 * supports Escape key & backdrop click dismissal, and scrolls long bodies cleanly.
 * Rendered inside the page; notifications must live outside this component.
 */
export function Modal({
    open,
    onClose,
    title,
    subtitle = '',
    children,
    maxWidth = 'max-w-lg',
    closeOnBackdrop = true,
}) {
    const titleId = useId();

    useEffect(() => {
        if (!open) return undefined;

        const previousOverflow = document.body.style.overflow;
        document.body.style.overflow = 'hidden';

        function handleKeyDown(e) {
            if (e.key === 'Escape' && onClose) {
                onClose();
            }
        }

        document.addEventListener('keydown', handleKeyDown);

        return () => {
            document.body.style.overflow = previousOverflow || '';
            document.removeEventListener('keydown', handleKeyDown);
        };
    }, [open, onClose]);

    if (!open) return null;

    function handleBackdropClick(e) {
        if (closeOnBackdrop && e.target === e.currentTarget && onClose) {
            onClose();
        }
    }

    return (
        <div
            onClick={handleBackdropClick}
            className="fixed inset-0 z-50 flex items-center justify-center bg-ink-900/55 p-4 backdrop-blur-xs transition-opacity"
            role="dialog"
            aria-modal="true"
            aria-label={title}
            aria-labelledby={titleId}
        >
            <div
                className={`animate-modal-in flex max-h-[90vh] w-full flex-col overflow-hidden ${maxWidth} rounded-2xl border border-surface-border bg-surface-card shadow-2xl ring-1 ring-ink-900/5`}
            >
                <div className="flex shrink-0 items-center justify-between gap-3 border-b border-surface-border bg-surface-bg/70 px-6 py-4">
                    <div className="min-w-0">
                        <h2 id={titleId} className="truncate text-lg font-bold text-ink-900">
                            {title}
                        </h2>
                        {subtitle && <p className="mt-0.5 text-xs text-ink-600">{subtitle}</p>}
                    </div>
                    <button
                        type="button"
                        onClick={onClose}
                        className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-lg text-ink-600 transition hover:bg-surface-muted hover:text-ink-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 cursor-pointer"
                        aria-label="إغلاق"
                    >
                        <X className="h-5 w-5" />
                    </button>
                </div>
                <div className="overflow-y-auto p-6">{children}</div>
            </div>
        </div>
    );
}
