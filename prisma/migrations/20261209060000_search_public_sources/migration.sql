-- Only public sources contribute their names to a dataset's search_vector.
-- Before this, a private source (internal sourcing workflow, isPublic = false)
-- linked to a published dataset made that dataset findable by the private
-- source's name. Also refresh when a source's visibility changes.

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
            WHERE ds.dataset_id = d.id AND s.is_public),
          (SELECT cp.display_name FROM contributor_profiles cp
            WHERE cp.id = d.contributor_id))), 'D')
  WHERE d.id = p_dataset_id;
$$;

DROP TRIGGER IF EXISTS sources_search_refresh ON sources;
CREATE TRIGGER sources_search_refresh
AFTER UPDATE OF name, acronym, is_public ON sources
FOR EACH ROW EXECUTE FUNCTION slod_trg_related_name_search();

-- Rebuild existing vectors with the corrected function.
SELECT slod_refresh_dataset_search(id) FROM datasets;
