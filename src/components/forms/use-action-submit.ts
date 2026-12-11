"use client";

import { startTransition } from "react";

/**
 * Submit a form to a `useActionState` dispatcher without React's automatic
 * form reset. A `<form action={fn}>` resets uncontrolled fields to their
 * `defaultValue` once the action finishes, which would wipe what the user
 * typed (and let a later autosave overwrite the saved draft with stale
 * values). Keep `action={dispatch}` on the form as the no-JavaScript fallback
 * and call this from `onSubmit`.
 */
export function submitWithoutReset(event: React.FormEvent<HTMLFormElement>, dispatch: (data: FormData) => void) {
  event.preventDefault();
  const submitter = (event.nativeEvent as SubmitEvent).submitter;
  const data = new FormData(event.currentTarget, submitter instanceof HTMLElement ? submitter : null);
  startTransition(() => dispatch(data));
}
