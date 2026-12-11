import * as React from 'react';
import { Slot } from '@radix-ui/react-slot';
import { cva, type VariantProps } from 'class-variance-authority';
import { cn } from '@/lib/utils';

const buttonStyles = cva(
  'inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-lg text-sm font-medium transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1B3B2B]/30 disabled:pointer-events-none disabled:opacity-50 cursor-pointer [&_svg]:pointer-events-none [&_svg]:shrink-0',
  {
    variants: {
      variant: {
        primary:
          'bg-[#1B3B2B] text-[#FAF8F4] hover:bg-[#142D20] shadow-xs',
        accent:
          'bg-[#C25E3A] text-white hover:bg-[#AA4F2E] shadow-xs',
        outline:
          'border border-[#DCD7CC] bg-white text-[#1E241E] hover:bg-[#F3F0E8] hover:border-[#C7C0B2]',
        subtle:
          'bg-[#EFECE4] text-[#1E241E] hover:bg-[#E5E0D5]',
        ghost:
          'text-[#4A534B] hover:bg-[#EFECE4] hover:text-[#171B17]',
        danger:
          'bg-[#B9382C] text-white hover:bg-[#9C2D23]',
      },
      size: {
        sm: 'h-8 px-3 text-xs',
        md: 'h-9 px-4 text-sm',
        lg: 'h-11 px-5 text-sm',
        icon: 'h-9 w-9',
        iconSm: 'h-8 w-8',
      },
    },
    defaultVariants: {
      variant: 'primary',
      size: 'md',
    },
  }
);

export interface ButtonProps
  extends React.ButtonHTMLAttributes<HTMLButtonElement>,
    VariantProps<typeof buttonStyles> {
  asChild?: boolean;
}

export const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(
  ({ className, variant, size, asChild = false, ...props }, ref) => {
    const Comp = asChild ? Slot : 'button';
    return (
      <Comp
        ref={ref}
        className={cn(buttonStyles({ variant, size }), className)}
        {...props}
      />
    );
  }
);
Button.displayName = 'Button';
