import React from 'react';
import { CheckCircle2, AlertTriangle, AlertCircle, HelpCircle } from 'lucide-react';
import { StatusSeverity } from '../types/tfl';
import { getStatusSeverity } from '../data/tflLineConfigs';

interface StatusBadgeProps {
  status: string;
  size?: 'sm' | 'md' | 'lg';
  className?: string;
  showIcon?: boolean;
}

export const StatusBadge: React.FC<StatusBadgeProps> = ({
  status,
  size = 'md',
  className = '',
  showIcon = true,
}) => {
  const severity: StatusSeverity = getStatusSeverity(status);

  const STYLES_MAP = {
    good: {
      bg: 'bg-emerald-50 text-emerald-800 border-emerald-300 dark:bg-emerald-950/60 dark:text-emerald-300 dark:border-emerald-700/60',
      icon: CheckCircle2,
      dot: 'bg-emerald-500',
    },
    minor: {
      bg: 'bg-amber-50 text-amber-900 border-amber-300 dark:bg-amber-950/60 dark:text-amber-300 dark:border-amber-700/60',
      icon: AlertCircle,
      dot: 'bg-amber-500',
    },
    severe: {
      bg: 'bg-rose-50 text-rose-900 border-rose-300 dark:bg-rose-950/60 dark:text-rose-300 dark:border-rose-700/60',
      icon: AlertTriangle,
      dot: 'bg-rose-600',
    },
    grey: {
      bg: 'bg-slate-100 text-slate-800 border-slate-300 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-700',
      icon: HelpCircle,
      dot: 'bg-slate-400',
    },
  } as const;

  const currentStyle = STYLES_MAP[severity];

  const sizeClasses = {
    sm: 'text-xs px-2 py-0.5 gap-1.5',
    md: 'text-xs sm:text-sm px-2.5 py-1 gap-1.5',
    lg: 'text-sm px-3.5 py-1.5 gap-2 font-semibold',
  }[size];

  const Icon = currentStyle.icon;

  return (
    <span
      className={`inline-flex items-center rounded-md font-medium border transition-colors shrink-0 ${currentStyle.bg} ${sizeClasses} ${className}`}
      role="status"
    >
      {showIcon && (
        <Icon
          className={`${
            size === 'sm' ? 'w-3.5 h-3.5' : size === 'lg' ? 'w-4 h-4' : 'w-4 h-4'
          } shrink-0`}
          aria-hidden="true"
        />
      )}
      <span className="truncate">{status}</span>
    </span>
  );
};
