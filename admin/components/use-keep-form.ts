"use client";

import { startTransition, type FormEvent } from "react";

/**
 * React resets a form after its action runs, which would wipe what an admin
 * typed whenever validation fails. Submitting through onSubmit instead keeps
 * the fields as they were; forms that should clear on success re-mount with a
 * new key.
 */
export function keepFieldsOnSubmit(action: (data: FormData) => void) {
  return (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    startTransition(() => action(data));
  };
}
