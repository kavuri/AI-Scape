import * as React from 'react';
import { cn } from '@/lib/utils';

export const Input = React.forwardRef<
  HTMLInputElement,
  React.InputHTMLAttributes<HTMLInputElement>
>(({ className, type = 'text', ...props }, ref) => (
  <input
    ref={ref}
    type={type}
    className={cn(
      'flex h-9 w-full rounded-lg border border-[#DCD7CC] bg-white px-3 py-1.5 text-sm text-[#181C18] placeholder:text-[#868D85] transition-colors focus-visible:outline-none focus-visible:border-[#1B3B2B] focus-visible:ring-2 focus-visible:ring-[#1B3B2B]/15 disabled:cursor-not-allowed disabled:opacity-50',
      className
    )}
    {...props}
  />
));
Input.displayName = 'Input';
