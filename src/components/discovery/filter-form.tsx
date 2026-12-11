import { useTranslations } from "next-intl";
import { Link } from "@/i18n/navigation";
import { buttonVariants } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import type { DiscoveryQuery } from "@/server/modules/discovery/params";
import { VERIFICATION_LEVELS } from "@/server/modules/discovery/params";
import type { FilterOptions } from "@/server/modules/discovery/search";

const fieldClass =
  "mt-1 block h-9 w-full rounded-md border border-input bg-card px-2 text-sm outline-none focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/40";

function Field({ id, label, children }: { id: string; label: string; children: React.ReactNode }) {
  return (
    <div>
      <label htmlFor={id} className="text-sm font-medium">
        {label}
      </label>
      {children}
    </div>
  );
}

/** Filter form (spec §5.2). A plain GET form: works without JavaScript. */
export function FilterForm({ action, query, options }: { action: string; query: DiscoveryQuery; options: FilterOptions }) {
  const t = useTranslations("Datasets");
  const tEnums = useTranslations("Enums");
  const any = t("any");

  const subcategories = options.categories.flatMap((c) => c.children.map((s) => ({ ...s, parent: c.name })));

  return (
    <form action={action} method="get" aria-labelledby="filters-heading" className="space-y-4">
      <div className="flex items-baseline justify-between border-b pb-2">
        <h2 id="filters-heading" className="text-sm font-semibold">
          {t("filtersHeading")}
        </h2>
        <Link href="/datasets" className="text-sm text-primary hover:underline">
          {t("clearFilters")}
        </Link>
      </div>
      {query.q ? <input type="hidden" name="q" value={query.q} /> : null}
      {query.sort !== "recent" && query.sort !== "relevance" ? <input type="hidden" name="sort" value={query.sort} /> : null}

      <Field id="f-category" label={t("filters.category")}>
        <select id="f-category" name="category" defaultValue={query.category ?? ""} className={fieldClass}>
          <option value="">{any}</option>
          {options.categories.map((c) => (
            <option key={c.slug} value={c.slug}>
              {c.name}
            </option>
          ))}
        </select>
      </Field>

      {subcategories.length > 0 ? (
        <Field id="f-subcategory" label={t("filters.subcategory")}>
          <select id="f-subcategory" name="subcategory" defaultValue={query.subcategory ?? ""} className={fieldClass}>
            <option value="">{any}</option>
            {subcategories.map((s) => (
              <option key={s.slug} value={s.slug}>
                {s.parent} › {s.name}
              </option>
            ))}
          </select>
        </Field>
      ) : null}

      <Field id="f-source" label={t("filters.source")}>
        <select id="f-source" name="source" defaultValue={query.source ?? ""} className={fieldClass}>
          <option value="">{any}</option>
          {options.sources.map((s) => (
            <option key={s.slug} value={s.slug}>
              {s.name}
            </option>
          ))}
        </select>
      </Field>

      <Field id="f-contributor" label={t("filters.contributor")}>
        <select id="f-contributor" name="contributor" defaultValue={query.contributor ?? ""} className={fieldClass}>
          <option value="">{any}</option>
          {options.contributors.map((c) => (
            <option key={c.username} value={c.username}>
              {c.displayName}
            </option>
          ))}
        </select>
      </Field>

      <div className="grid grid-cols-2 gap-3">
        <Field id="f-format" label={t("filters.format")}>
          <select id="f-format" name="format" defaultValue={query.format ?? ""} className={fieldClass}>
            <option value="">{any}</option>
            {options.formats.map((f) => (
              <option key={f} value={f}>
                {f}
              </option>
            ))}
          </select>
        </Field>
        <Field id="f-host" label={t("filters.host")}>
          <select id="f-host" name="host" defaultValue={query.host ?? ""} className={fieldClass}>
            <option value="">{any}</option>
            {options.hosts.map((h) => (
              <option key={h} value={h}>
                {tEnums(`HostingProvider.${h as "GITHUB"}`)}
              </option>
            ))}
          </select>
        </Field>
      </div>

      <Field id="f-license" label={t("filters.license")}>
        <select id="f-license" name="license" defaultValue={query.license ?? ""} className={fieldClass}>
          <option value="">{any}</option>
          {options.licenses.map((l) => (
            <option key={l.id} value={l.id}>
              {l.name}
            </option>
          ))}
        </select>
      </Field>

      <Field id="f-verification" label={t("filters.verification")}>
        <select id="f-verification" name="verification" defaultValue={query.verification ?? ""} className={fieldClass}>
          <option value="">{any}</option>
          {VERIFICATION_LEVELS.map((v) => (
            <option key={v} value={v}>
              {tEnums(`VerificationLevel.${v}`)}
            </option>
          ))}
        </select>
      </Field>

      <div className="grid grid-cols-2 gap-3">
        <Field id="f-geo" label={t("filters.geo")}>
          <select id="f-geo" name="geo" defaultValue={query.geo ?? ""} className={fieldClass}>
            <option value="">{any}</option>
            {options.geographies.map((g) => (
              <option key={g} value={g}>
                {g}
              </option>
            ))}
          </select>
        </Field>
        <Field id="f-year" label={t("filters.year")}>
          <input
            id="f-year"
            name="year"
            type="number"
            inputMode="numeric"
            min={1800}
            max={2200}
            placeholder={t("filters.yearPlaceholder")}
            defaultValue={query.year ?? ""}
            className={fieldClass}
          />
        </Field>
      </div>

      <fieldset>
        <legend className="mb-1 text-sm font-semibold">{t("filters.publicationDate")}</legend>
        <div className="grid grid-cols-2 gap-3">
          <Field id="f-pub-from" label={t("filters.publishedFrom")}>
            <input id="f-pub-from" name="publishedFrom" type="date" defaultValue={query.publishedFrom ?? ""} className={fieldClass} />
          </Field>
          <Field id="f-pub-to" label={t("filters.publishedTo")}>
            <input id="f-pub-to" name="publishedTo" type="date" defaultValue={query.publishedTo ?? ""} className={fieldClass} />
          </Field>
        </div>
      </fieldset>

      <fieldset>
        <legend className="mb-1 text-sm font-semibold">{t("filters.updatedDate")}</legend>
        <div className="grid grid-cols-2 gap-3">
          <Field id="f-upd-from" label={t("filters.updatedFrom")}>
            <input id="f-upd-from" name="updatedFrom" type="date" defaultValue={query.updatedFrom ?? ""} className={fieldClass} />
          </Field>
          <Field id="f-upd-to" label={t("filters.updatedTo")}>
            <input id="f-upd-to" name="updatedTo" type="date" defaultValue={query.updatedTo ?? ""} className={fieldClass} />
          </Field>
        </div>
      </fieldset>

      <button type="submit" className={cn(buttonVariants(), "w-full")}>
        {t("applyFilters")}
      </button>
    </form>
  );
}
