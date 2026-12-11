"use client";

import { createContext, useContext } from "react";
import { useTranslations } from "next-intl";
import { codeText } from "@/i18n/codes";
import { cn } from "@/lib/utils";

/**
 * Form controls for contributor forms. Errors arrive as codes (keys under
 * Submit.errors) and are translated here; unknown codes fall back to "invalid".
 */

/**
 * The id of the form these controls belong to, when they sit outside it (the
 * submission steps hold other forms, and forms cannot be nested). Unset means
 * the enclosing form, as usual.
 */
export const FormIdContext = createContext<string | undefined>(undefined);

const control =
  "mt-1 block w-full rounded-md border bg-background px-3 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring aria-invalid:border-destructive";

type Common = {
  name: string;
  label: string;
  hint?: string;
  error?: string;
  required?: boolean;
  recommended?: boolean;
  className?: string;
};

export function useErrorText() {
  const t = useTranslations("Submit.errors");
  return (code: string | undefined) => (code ? codeText(t, code, "invalid") : undefined);
}

function Label({ id, label, required, recommended }: { id: string; label: string; required?: boolean; recommended?: boolean }) {
  const t = useTranslations("Submit");
  return (
    <label htmlFor={id} className="block text-sm font-medium">
      {label}
      {required ? <span className="ml-1 text-xs font-normal text-muted-foreground">({t("requiredMark")})</span> : null}
      {recommended ? <span className="ml-1 text-xs font-normal text-muted-foreground">({t("recommendedMark")})</span> : null}
    </label>
  );
}

function Help({ id, hint, error }: { id: string; hint?: string; error?: string }) {
  const errorText = useErrorText()(error);
  return (
    <>
      {hint ? (
        <p id={`${id}-hint`} className="mt-1 text-xs text-muted-foreground">
          {hint}
        </p>
      ) : null}
      {errorText ? (
        <p id={`${id}-error`} className="mt-1 text-xs font-medium text-destructive">
          {errorText}
        </p>
      ) : null}
    </>
  );
}

function describedBy(id: string, hint?: string, error?: string) {
  return [hint ? `${id}-hint` : null, error ? `${id}-error` : null].filter(Boolean).join(" ") || undefined;
}

const idFor = (name: string) => `f-${name.replace(/[^a-zA-Z0-9_-]/g, "-")}`;

export function TextInput({
  name,
  label,
  hint,
  error,
  required,
  recommended,
  className,
  ...input
}: Common & Omit<React.InputHTMLAttributes<HTMLInputElement>, "name">) {
  const id = idFor(name);
  const form = useContext(FormIdContext);
  return (
    <div className={className}>
      <Label id={id} label={label} required={required} recommended={recommended} />
      <input
        id={id}
        name={name}
        form={form}
        aria-invalid={error ? true : undefined}
        aria-describedby={describedBy(id, hint, error)}
        className={cn(control, "h-10")}
        {...input}
      />
      <Help id={id} hint={hint} error={error} />
    </div>
  );
}

export function TextArea({
  name,
  label,
  hint,
  error,
  required,
  recommended,
  className,
  ...input
}: Common & Omit<React.TextareaHTMLAttributes<HTMLTextAreaElement>, "name">) {
  const id = idFor(name);
  const form = useContext(FormIdContext);
  return (
    <div className={className}>
      <Label id={id} label={label} required={required} recommended={recommended} />
      <textarea
        id={id}
        name={name}
        form={form}
        rows={4}
        aria-invalid={error ? true : undefined}
        aria-describedby={describedBy(id, hint, error)}
        className={cn(control, "py-2")}
        {...input}
      />
      <Help id={id} hint={hint} error={error} />
    </div>
  );
}

export type Option = { value: string; label: string };
export type OptionGroup = { label: string; options: Option[] };

export function SelectField({
  name,
  label,
  hint,
  error,
  required,
  recommended,
  className,
  placeholder,
  options,
  groups,
  ...select
}: Common & {
  placeholder?: string;
  options?: Option[];
  groups?: OptionGroup[];
} & Omit<React.SelectHTMLAttributes<HTMLSelectElement>, "name">) {
  const id = idFor(name);
  const form = useContext(FormIdContext);
  return (
    <div className={className}>
      <Label id={id} label={label} required={required} recommended={recommended} />
      <select
        id={id}
        name={name}
        form={form}
        aria-invalid={error ? true : undefined}
        aria-describedby={describedBy(id, hint, error)}
        className={cn(control, "h-10")}
        {...select}
      >
        {placeholder !== undefined ? <option value="">{placeholder}</option> : null}
        {options?.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
        {groups?.map((g) => (
          <optgroup key={g.label} label={g.label}>
            {g.options.map((o) => (
              <option key={o.value} value={o.value}>
                {o.label}
              </option>
            ))}
          </optgroup>
        ))}
      </select>
      <Help id={id} hint={hint} error={error} />
    </div>
  );
}

export function CheckboxField({
  name,
  label,
  hint,
  error,
  className,
  ...input
}: Omit<Common, "required" | "recommended"> & Omit<React.InputHTMLAttributes<HTMLInputElement>, "name" | "type">) {
  const id = idFor(name);
  const form = useContext(FormIdContext);
  return (
    <div className={className}>
      <div className="flex items-start gap-2">
        <input
          id={id}
          name={name}
          form={form}
          type="checkbox"
          aria-invalid={error ? true : undefined}
          aria-describedby={describedBy(id, hint, error)}
          className="mt-0.5 size-4 rounded border"
          {...input}
        />
        <label htmlFor={id} className="text-sm">
          {label}
        </label>
      </div>
      <Help id={id} hint={hint} error={error} />
    </div>
  );
}

export function Fieldset({ legend, children, className }: { legend: string; children: React.ReactNode; className?: string }) {
  return (
    <fieldset className={cn("space-y-4 rounded-md border bg-card p-5", className)}>
      <legend className="heading-serif px-1 text-lg">{legend}</legend>
      {children}
    </fieldset>
  );
}
