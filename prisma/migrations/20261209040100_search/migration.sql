-- SLOD full-text search (spec §5.1).
-- Prisma does not manage these objects (functions, triggers, expression/GIN
-- indexes); they are owned by this migration. The CI drift check runs
-- `prisma migrate diff` from migrations to schema, which ignores them.
--
-- Weighting: A title · B keywords + tags · C summary + description ·
--            D category, institution and contributor names.

CREATE EXTENSION IF NOT EXISTS pg_trgm;

CREATE OR REPLACE FUNCTION slod_refresh_dataset_search(p_dataset_id uuid)
RETURNS void
LANGUAGE sql
AS $$
  UPDATE datasets d
  SET search_vector =
      setweight(to_tsvector('english', coalesce(d.title, '')), 'A')
   || setweight(to_tsvector('english',
        concat_ws(' ',
          array_to_string(d.keywords, ' '),
          (SELECT string_agg(t.name, ' ')
             FROM dataset_tags dt JOIN tags t ON t.id = dt.tag_id
            WHERE dt.dataset_id = d.id))), 'B')
   || setweight(to_tsvector('english',
        concat_ws(' ', d.summary, d.description)), 'C')
   || setweight(to_tsvector('english',
        concat_ws(' ',
          (SELECT c.name FROM categories c WHERE c.id = d.category_id),
          (SELECT c.name FROM categories c WHERE c.id = d.subcategory_id),
          (SELECT string_agg(concat_ws(' ', s.name, s.acronym), ' ')
             FROM dataset_sources ds JOIN sources s ON s.id = ds.source_id
            WHERE ds.dataset_id = d.id),
          (SELECT cp.display_name FROM contributor_profiles cp
            WHERE cp.id = d.contributor_id))), 'D')
  WHERE d.id = p_dataset_id;
$$;

-- datasets: own text columns. search_vector is not in the column list, so the
-- UPDATE above does not re-fire this trigger.
CREATE OR REPLACE FUNCTION slod_trg_datasets_search() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  PERFORM slod_refresh_dataset_search(NEW.id);
  RETURN NULL;
END $$;

CREATE TRIGGER datasets_search_refresh
AFTER INSERT OR UPDATE OF title, summary, description, keywords,
  category_id, subcategory_id, contributor_id
ON datasets
FOR EACH ROW EXECUTE FUNCTION slod_trg_datasets_search();

-- Link tables (dataset_tags, dataset_sources): refresh the affected dataset.
CREATE OR REPLACE FUNCTION slod_trg_dataset_link_search() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP IN ('INSERT', 'UPDATE') THEN
    PERFORM slod_refresh_dataset_search(NEW.dataset_id);
  END IF;
  IF TG_OP IN ('DELETE', 'UPDATE') THEN
    PERFORM slod_refresh_dataset_search(OLD.dataset_id);
  END IF;
  RETURN NULL;
END $$;

CREATE TRIGGER dataset_tags_search_refresh
AFTER INSERT OR UPDATE OR DELETE ON dataset_tags
FOR EACH ROW EXECUTE FUNCTION slod_trg_dataset_link_search();

CREATE TRIGGER dataset_sources_search_refresh
AFTER INSERT OR UPDATE OR DELETE ON dataset_sources
FOR EACH ROW EXECUTE FUNCTION slod_trg_dataset_link_search();

-- Renames of related entities refresh every dataset that mentions them.
CREATE OR REPLACE FUNCTION slod_trg_related_name_search() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE r record;
BEGIN
  IF TG_TABLE_NAME = 'categories' THEN
    FOR r IN SELECT id FROM datasets WHERE category_id = NEW.id OR subcategory_id = NEW.id LOOP
      PERFORM slod_refresh_dataset_search(r.id);
    END LOOP;
  ELSIF TG_TABLE_NAME = 'sources' THEN
    FOR r IN SELECT DISTINCT dataset_id AS id FROM dataset_sources WHERE source_id = NEW.id LOOP
      PERFORM slod_refresh_dataset_search(r.id);
    END LOOP;
  ELSIF TG_TABLE_NAME = 'contributor_profiles' THEN
    FOR r IN SELECT id FROM datasets WHERE contributor_id = NEW.id LOOP
      PERFORM slod_refresh_dataset_search(r.id);
    END LOOP;
  ELSIF TG_TABLE_NAME = 'tags' THEN
    FOR r IN SELECT dataset_id AS id FROM dataset_tags WHERE tag_id = NEW.id LOOP
      PERFORM slod_refresh_dataset_search(r.id);
    END LOOP;
  END IF;
  RETURN NULL;
END $$;

CREATE TRIGGER categories_search_refresh
AFTER UPDATE OF name ON categories
FOR EACH ROW EXECUTE FUNCTION slod_trg_related_name_search();

CREATE TRIGGER sources_search_refresh
AFTER UPDATE OF name, acronym ON sources
FOR EACH ROW EXECUTE FUNCTION slod_trg_related_name_search();

CREATE TRIGGER contributor_profiles_search_refresh
AFTER UPDATE OF display_name ON contributor_profiles
FOR EACH ROW EXECUTE FUNCTION slod_trg_related_name_search();

CREATE TRIGGER tags_search_refresh
AFTER UPDATE OF name ON tags
FOR EACH ROW EXECUTE FUNCTION slod_trg_related_name_search();

-- Indexes.
CREATE INDEX datasets_search_vector_gin ON datasets USING gin (search_vector);
CREATE INDEX datasets_title_trgm ON datasets USING gin (lower(title) gin_trgm_ops);
