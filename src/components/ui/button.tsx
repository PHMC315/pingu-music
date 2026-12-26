import { Button as BaseButton } from '@base-ui/react/button';
import { cva, type VariantProps } from 'class-variance-authority';
import type { ComponentProps } from 'react';
import { cn } from '../../lib/utils';

const buttonVariants = cva(
  'inline-flex min-h-10 cursor-pointer items-center justify-center gap-2 rounded-lg px-4 py-2 text-sm font-medium transition-transform duration-[120ms] ease-out select-none active:scale-[0.97] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:cursor-not-allowed disabled:opacity-50',
  {
    variants: {
      variant: {
        primary: 'bg-accent text-canvas hover:bg-accent-hover',
        surface: 'border border-subtle bg-elevated text-primary hover:bg-hover',
        ghost: 'text-secondary hover:bg-hover hover:text-primary',
      },
    },
    defaultVariants: {
      variant: 'surface',
    },
  },
);

export type ButtonProps = ComponentProps<typeof BaseButton> &
  VariantProps<typeof buttonVariants>;

export function Button({ className, variant, ...props }: ButtonProps) {
  return (
    <BaseButton className={cn(buttonVariants({ variant }), className)} {...props} />
  );
}
