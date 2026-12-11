import * as React from 'react';
import { cn } from '@/lib/utils';

export function SurfaceCard({
  className,
  ...props
}: React.HTMLAttributes<HTMLDivElement>) {
  return (
    <div
      className={cn(
        'rounded-2xl border border-[#E4DFD4] bg-white text-[#181C18] shadow-[0_1px_2px_rgba(24,28,24,0.04)]',
        className
      )}
      {...props}
    />
  );
}

export function SurfaceCardHeader({
  className,
  ...props
}: React.HTMLAttributes<HTMLDivElement>) {
  return (
    <div
      className={cn(
        'flex flex-col gap-1 border-b border-[#EFECE4] px-5 py-4',
        className
      )}
      {...props}
    />
  );
}

export function SurfaceCardBody({
  className,
  ...props
}: React.HTMLAttributes<HTMLDivElement>) {
  return <div className={cn('px-5 py-4', className)} {...props} />;
}

export function SurfaceCardFooter({
  className,
  ...props
}: React.HTMLAttributes<HTMLDivElement>) {
  return (
    <div
      className={cn(
        'flex items-center justify-between gap-3 border-t border-[#EFECE4] bg-[#FAF8F4]/80 px-5 py-3 rounded-b-2xl',
        className
      )}
      {...props}
    />
  );
}
