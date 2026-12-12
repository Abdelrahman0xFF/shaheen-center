import { useId } from 'react';

export function Select({
    label,
    error,
    hint,
    id,
    options = [],
    placeholder,
    className = '',
    ...props
}) {
    const generatedId = useId();
    const selectId = id || props.name || generatedId;
    const messageId = error || hint ? `${selectId}-msg` : undefined;

    return (
        <div className="space-y-1.5">
            {label && (
                <div className="flex items-center gap-1">
                    <label htmlFor={selectId} className="block text-sm font-semibold text-ink-700">
                        {label}
                    </label>
                    {props.required && (
                        <span className="text-sm font-semibold text-status-due" aria-hidden="true">
                            *
                        </span>
                    )}
                </div>
            )}
            <select
                id={selectId}
                aria-invalid={error ? 'true' : undefined}
                aria-describedby={messageId}
                className={`w-full min-h-[44px] rounded-lg border bg-surface-card px-3.5 py-2 text-sm text-ink-900 transition focus:border-brand-500 focus:outline-none focus:ring-2 focus:ring-brand-500/20 disabled:cursor-not-allowed disabled:bg-surface-muted disabled:text-ink-600 ${
                    error ? 'border-status-due' : 'border-surface-border'
                } ${className}`}
                {...props}
            >
                {placeholder && <option value="">{placeholder}</option>}
                {options.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                        {opt.label}
                    </option>
                ))}
            </select>
            {error ? (
                <p id={messageId} role="alert" className="text-xs font-medium text-status-due">
                    {error}
                </p>
            ) : hint ? (
                <p id={messageId} className="text-xs text-ink-600">
                    {hint}
                </p>
            ) : null}
        </div>
    );
}
