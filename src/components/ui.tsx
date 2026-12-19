import React from 'react';
import { X } from 'lucide-react';

interface SwitchProps {
  checked: boolean;
  onChange: (next: boolean) => void;
  label: string;
  disabled?: boolean;
  size?: 'md' | 'lg';
}

export function Switch({
  checked,
  onChange,
  label,
  disabled = false,
  size = 'md',
}: SwitchProps) {
  const trackClasses =
    size === 'lg' ? 'h-8 w-14' : 'h-6 w-11';
  const thumbClasses =
    size === 'lg'
      ? checked
        ? 'h-6 w-6 translate-x-7'
        : 'h-6 w-6 translate-x-1'
      : checked
        ? 'h-4 w-4 translate-x-6'
        : 'h-4 w-4 translate-x-1';

  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className={`relative inline-flex shrink-0 items-center rounded-full border transition-colors duration-150 ${trackClasses} ${
        disabled ? 'cursor-not-allowed opacity-50' : 'cursor-pointer'
      } ${
        checked
          ? 'border-[#15803d] bg-[#16a34a] dark:border-[#22c55e] dark:bg-[#16a34a]'
          : 'border-[#cbd5cf] bg-[#e2e8e4] dark:border-[#2f4237] dark:bg-[#1f2d25]'
      }`}
    >
      <span
        className={`pointer-events-none inline-block transform rounded-full bg-white shadow-sm transition-transform duration-150 ${thumbClasses}`}
      />
    </button>
  );
}

interface EmptyStateProps {
  icon: React.ReactNode;
  title: string;
  description: string;
  action?: React.ReactNode;
}

export function EmptyState({ icon, title, description, action }: EmptyStateProps) {
  return (
    <div className="flex flex-col items-center justify-center rounded-xl border border-dashed border-[#d4ddd7] bg-[#f8fbf9] px-6 py-12 text-center dark:border-[#24342b] dark:bg-[#0f1713]">
      <div className="mb-3 flex h-11 w-11 items-center justify-center rounded-full bg-[#e6f4ea] text-[#15803d] dark:bg-[#173022] dark:text-[#4ade80]">
        {icon}
      </div>
      <h3 className="text-sm font-semibold text-[#0f1b14] dark:text-[#ecf3ee]">{title}</h3>
      <p className="mt-1.5 max-w-sm text-xs leading-relaxed text-[#52645a] dark:text-[#8ea397]">
        {description}
      </p>
      {action ? <div className="mt-5">{action}</div> : null}
    </div>
  );
}

interface ModalProps {
  open: boolean;
  title: string;
  subtitle?: string;
  onClose: () => void;
  children: React.ReactNode;
  maxWidth?: string;
}

export function Modal({
  open,
  title,
  subtitle,
  onClose,
  children,
  maxWidth = 'max-w-lg',
}: ModalProps) {
  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/45 p-0 backdrop-blur-[2px] sm:items-center sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-label={title}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        className={`w-full ${maxWidth} max-h-[90vh] overflow-y-auto rounded-t-2xl border border-[#dce4df] bg-white shadow-xl sm:rounded-2xl dark:border-[#233229] dark:bg-[#131d17]`}
      >
        <div className="sticky top-0 z-10 flex items-start justify-between gap-4 border-b border-[#e8eeea] bg-white px-5 py-4 dark:border-[#1f2d25] dark:bg-[#131d17]">
          <div className="min-w-0">
            <h2 className="text-base font-semibold text-[#0f1b14] dark:text-[#ecf3ee]">
              {title}
            </h2>
            {subtitle ? (
              <p className="mt-0.5 text-xs text-[#52645a] dark:text-[#8ea397]">{subtitle}</p>
            ) : null}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="关闭弹窗"
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-[#52645a] transition-colors hover:bg-[#edf2ef] hover:text-[#0f1b14] dark:text-[#8ea397] dark:hover:bg-[#1d2b23] dark:hover:text-[#ecf3ee]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
        <div className="px-5 py-5">{children}</div>
      </div>
    </div>
  );
}

interface ConfirmDialogProps {
  open: boolean;
  title: string;
  description: string;
  confirmLabel?: string;
  cancelLabel?: string;
  danger?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}

export function ConfirmDialog({
  open,
  title,
  description,
  confirmLabel = '确认',
  cancelLabel = '取消',
  danger = false,
  onConfirm,
  onCancel,
}: ConfirmDialogProps) {
  return (
    <Modal open={open} title={title} onClose={onCancel} maxWidth="max-w-sm">
      <p className="text-sm leading-relaxed text-[#415349] dark:text-[#a8bbb0]">
        {description}
      </p>
      <div className="mt-6 flex items-center justify-end gap-3">
        <button
          type="button"
          onClick={onCancel}
          className="rounded-lg border border-[#d6e0da] bg-white px-4 py-2 text-sm font-medium text-[#2c3d33] transition-colors hover:bg-[#f2f6f4] dark:border-[#2a3b31] dark:bg-[#18241d] dark:text-[#d2ded7] dark:hover:bg-[#203026]"
        >
          {cancelLabel}
        </button>
        <button
          type="button"
          onClick={onConfirm}
          className={`rounded-lg px-4 py-2 text-sm font-medium text-white transition-colors ${
            danger
              ? 'bg-[#dc2626] hover:bg-[#b91c1c]'
              : 'bg-[#15803d] hover:bg-[#166534]'
          }`}
        >
          {confirmLabel}
        </button>
      </div>
    </Modal>
  );
}

export function SectionHeader({
  title,
  description,
  action,
}: {
  title: string;
  description?: string;
  action?: React.ReactNode;
}) {
  return (
    <div className="flex flex-wrap items-end justify-between gap-3">
      <div>
        <h2 className="text-sm font-semibold text-[#0f1b14] dark:text-[#ecf3ee]">{title}</h2>
        {description ? (
          <p className="mt-0.5 text-xs text-[#52645a] dark:text-[#8ea397]">{description}</p>
        ) : null}
      </div>
      {action ? <div className="shrink-0">{action}</div> : null}
    </div>
  );
}
