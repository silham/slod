"use client";

import { useActionState } from "react";
import { useTranslations } from "next-intl";
import { buttonVariants } from "@/components/ui/button";
import { FormMessage } from "@/components/auth/auth-form-parts";
import { CheckboxField, TextArea, TextInput } from "@/components/forms/fields";
import { codeText } from "@/i18n/codes";
import { submitWithoutReset } from "@/components/forms/use-action-submit";
import { updateProfileAction, type FormState } from "@/server/actions/contributions";

export type ProfileValues = {
  displayName: string;
  bio: string;
  affiliationText: string;
  affiliationVerified: boolean;
  website: string;
  githubUsername: string;
  huggingfaceUsername: string;
  isPublic: boolean;
};

export function ProfileForm({ values, githubConnected }: { values: ProfileValues; githubConnected: boolean }) {
  const t = useTranslations("Dashboard.profile");
  const errorsT = useTranslations("Submit.errors");
  const [state, dispatch, pending] = useActionState(updateProfileAction, { ok: true, errors: {} } as FormState);
  const e = state.errors;

  return (
    <form action={dispatch} onSubmit={(e) => submitWithoutReset(e, dispatch)} noValidate className="max-w-2xl space-y-5">
      <TextInput
        name="displayName"
        label={t("displayName")}
        defaultValue={values.displayName}
        error={e.displayName}
        required
        maxLength={100}
      />
      <TextArea name="bio" label={t("bio")} defaultValue={values.bio} error={e.bio} rows={4} />
      <div>
        <TextInput
          name="affiliationText"
          label={t("organization")}
          hint={values.affiliationVerified ? t("affiliationVerified") : t("organizationHint")}
          defaultValue={values.affiliationText}
          error={e.affiliationText}
        />
      </div>
      <TextInput name="website" label={t("website")} type="url" inputMode="url" defaultValue={values.website} error={e.website} />
      <div className="grid gap-4 sm:grid-cols-2">
        <TextInput
          name="githubUsername"
          label={t("github")}
          hint={githubConnected ? t("githubReplacedHint") : t("githubHint")}
          defaultValue={values.githubUsername}
          error={e.githubUsername}
        />
        <TextInput
          name="huggingfaceUsername"
          label={t("huggingface")}
          hint={t("githubHint")}
          defaultValue={values.huggingfaceUsername}
          error={e.huggingfaceUsername}
        />
      </div>
      <CheckboxField name="isPublic" label={t("isPublic")} defaultChecked={values.isPublic} />
      <div aria-live="polite">
        {e._form ? <FormMessage kind="error">{codeText(errorsT, e._form, "generic")}</FormMessage> : null}
        {state.ok && state.savedAt ? <FormMessage kind="success">{t("saved")}</FormMessage> : null}
      </div>
      <button type="submit" disabled={pending} className={buttonVariants({ size: "lg" })}>
        {t("save")}
      </button>
    </form>
  );
}
