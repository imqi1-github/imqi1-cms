<script setup lang="ts">
import type { PrimitiveProps } from "reka-ui";
import type { HTMLAttributes } from "vue";
import { Primitive } from "reka-ui";

import { cn } from "@/lib/utils";

const variantClasses = {
  default: "border-transparent bg-primary text-primary-foreground hover:bg-primary/90",
  destructive: "border-transparent bg-destructive text-white hover:bg-destructive/90 dark:bg-destructive/60",
  outline:
    "border-border bg-background hover:bg-accent hover:text-accent-foreground dark:bg-input/30 dark:border-input dark:hover:bg-input/50",
  secondary: "border-transparent bg-secondary text-secondary-foreground hover:bg-secondary/80",
  ghost: "border-transparent hover:bg-accent hover:text-accent-foreground dark:hover:bg-accent/50",
  link: "border-transparent text-primary underline-offset-4 hover:underline",
} as const;

const sizeClasses = {
  default: "h-9 px-4 py-2 has-[>svg]:px-3",
  sm: "h-8 rounded-md gap-1.5 px-3 has-[>svg]:px-2.5",
  lg: "h-10 rounded-md px-6 has-[>svg]:px-4",
  icon: "size-9",
  "icon-sm": "size-8",
  "icon-lg": "size-10",
} as const;

const props = withDefaults(
  defineProps<
    PrimitiveProps & {
      variant?: keyof typeof variantClasses;
      size?: keyof typeof sizeClasses;
      class?: HTMLAttributes["class"];
    }
  >(),
  {
    as: "button",
    variant: "default",
    size: "default",
  },
);
</script>

<template>
  <Primitive
    data-slot="button"
    :data-variant="variant"
    :data-size="size"
    :as="as"
    :as-child="asChild"
    :class="
      cn(
        'cursor-pointer inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-md border text-sm font-medium transition-colors disabled:pointer-events-none disabled:opacity-50 [&_svg]:pointer-events-none [&_svg:not([class*=\'size-\'])]:size-4 shrink-0 [&_svg]:shrink-0 outline-none focus-visible:border-foreground aria-invalid:border-destructive',
        variantClasses[variant],
        sizeClasses[size],
        props.class,
      )
    "
  >
    <slot />
  </Primitive>
</template>
