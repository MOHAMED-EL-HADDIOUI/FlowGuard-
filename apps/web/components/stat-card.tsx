import { cn } from '../lib/utils';
import { type LucideIcon } from 'lucide-react';

interface StatCardProps {
  title: string;
  value: string | number;
  icon: LucideIcon;
  trend?: string;
  trendUp?: boolean;
  variant?: 'default' | 'success' | 'warning' | 'error';
}

export function StatCard({
  title,
  value,
  icon: Icon,
  trend,
  trendUp,
  variant = 'default',
}: StatCardProps) {
  const variantStyles = {
    default: 'text-blue-400',
    success: 'text-green-400',
    warning: 'text-yellow-400',
    error: 'text-red-400',
  };

  return (
    <div className="glass p-5 rounded-2xl flex flex-col gap-3">
      <div className="flex items-center justify-between">
        <span className="text-xs font-bold text-muted-foreground uppercase tracking-wider">
          {title}
        </span>
        <Icon className={cn('w-5 h-5', variantStyles[variant])} aria-hidden="true" />
      </div>
      <div className="text-2xl font-bold">{value}</div>
      {trend && (
        <div
          className={cn(
            'text-xs font-medium',
            trendUp ? 'text-green-400' : 'text-red-400'
          )}
        >
          {trend}
        </div>
      )}
    </div>
  );
}
