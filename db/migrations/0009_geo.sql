-- M3-1, M3-2 • Geospatial foundation: versioned enrichment, places, population grid, catchments.
--
-- Spatial engine. PostGIS is the target engine (DEC-313) but is not installed on this cluster yet
-- (DEC-372). Until it is, positions are stored as plain longitude and latitude, the spatial index
-- is a GiST index on the built-in point and box types, and every distance and area is computed by
-- the geodesy module on the WGS84 ellipsoid, the model PostGIS geography uses. Moving to PostGIS
-- adds geography columns and replaces the index; stored indicators keep their meaning.

-- One import of place and population data. Indicators always name the version they came from,
-- so an old result can still be explained after a newer version is activated.
CREATE TABLE enrichment_version (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  label text NOT NULL UNIQUE CHECK (char_length(label) BETWEEN 3 AND 120),
  -- 'network' serves real stations. 'fixture' serves synthetic stations only: the two never mix.
  scope text NOT NULL CHECK (scope IN ('network', 'fixture')),
  status text NOT NULL DEFAULT 'building' CHECK (status IN ('building', 'ready', 'active', 'retired', 'failed')),
  -- Source name, release, licence, attribution, file digest and row counts.
  poi_source jsonb,
  population_source jsonb,
  -- Declared extents as arrays of [west, south, east, north]. NULL means the source says nothing anywhere.
  poi_extent jsonb,
  population_extent jsonb,
  -- Distance model, radii, taxonomy version, analysis parameters used.
  method jsonb NOT NULL DEFAULT '{}'::jsonb,
  stats jsonb NOT NULL DEFAULT '{}'::jsonb,
  note text,
  is_synthetic boolean NOT NULL DEFAULT false,
  created_by uuid REFERENCES account (id),
  created_at timestamptz NOT NULL DEFAULT now(),
  activated_at timestamptz,
  retired_at timestamptz,
  CHECK ((scope = 'fixture') = is_synthetic)
);
CREATE UNIQUE INDEX enrichment_one_active_idx ON enrichment_version (scope) WHERE status = 'active';

-- Places of interest kept for map layers and for recomputation: only those within the largest
-- radius of at least one station.
CREATE TABLE poi (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  version_id uuid NOT NULL REFERENCES enrichment_version (id) ON DELETE CASCADE,
  source_key text NOT NULL,
  name text,
  source_category text,
  grp text NOT NULL,
  brand text,
  confidence real,
  longitude double precision NOT NULL CHECK (longitude BETWEEN -180 AND 180),
  latitude double precision NOT NULL CHECK (latitude BETWEEN -90 AND 90),
  UNIQUE (version_id, source_key)
);
CREATE INDEX poi_position_idx ON poi USING gist (point(longitude, latitude));
CREATE INDEX poi_group_idx ON poi (version_id, grp);

-- Cells of the population grid near stations. population NULL: the source has no value there.
CREATE TABLE population_cell (
  version_id uuid NOT NULL REFERENCES enrichment_version (id) ON DELETE CASCADE,
  col integer NOT NULL,
  "row" integer NOT NULL,
  west double precision NOT NULL,
  south double precision NOT NULL,
  east double precision NOT NULL,
  north double precision NOT NULL,
  population real CHECK (population >= 0),
  PRIMARY KEY (version_id, col, "row"),
  CHECK (west < east AND south < north)
);
CREATE INDEX population_cell_box_idx ON population_cell USING gist (box(point(west, south), point(east, north)));

-- Precomputed indicators of one station, one radius, one version.
-- A count is NULL exactly when coverage is unknown: unknown is never stored as zero.
CREATE TABLE catchment (
  station_id uuid NOT NULL REFERENCES station (id) ON DELETE CASCADE,
  version_id uuid NOT NULL REFERENCES enrichment_version (id) ON DELETE CASCADE,
  radius_m integer NOT NULL CHECK (radius_m IN (500, 1000, 3000, 5000)),
  poi_coverage text NOT NULL CHECK (poi_coverage IN ('covered', 'partial', 'unknown')),
  poi_share real NOT NULL CHECK (poi_share BETWEEN 0 AND 1),
  poi_total integer CHECK (poi_total >= 0),
  poi_band integer CHECK (poi_band >= 0),
  -- Per place group: cumulative count, band count, nearest distance in metres.
  groups jsonb,
  population_coverage text NOT NULL CHECK (population_coverage IN ('covered', 'partial', 'unknown')),
  population_share real NOT NULL CHECK (population_share BETWEEN 0 AND 1),
  population_total double precision CHECK (population_total >= 0),
  population_band double precision,
  settled_share real,
  grid_limited boolean NOT NULL DEFAULT false,
  computed_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (station_id, version_id, radius_m),
  CHECK ((poi_coverage = 'unknown') = (poi_total IS NULL)),
  CHECK ((poi_total IS NULL) = (groups IS NULL)),
  CHECK ((population_coverage = 'unknown') = (population_total IS NULL))
);
CREATE INDEX catchment_version_idx ON catchment (version_id, radius_m);

-- Reading of a station against comparable stations of the same version: reference group,
-- percentiles per radius and category, archetype indication with its evidence.
CREATE TABLE location_profile (
  station_id uuid NOT NULL REFERENCES station (id) ON DELETE CASCADE,
  version_id uuid NOT NULL REFERENCES enrichment_version (id) ON DELETE CASCADE,
  comparison_group text NOT NULL,
  group_size integer NOT NULL CHECK (group_size >= 0),
  archetype text NOT NULL,
  secondary_archetype text,
  evidence jsonb NOT NULL DEFAULT '[]'::jsonb,
  limitations jsonb NOT NULL DEFAULT '[]'::jsonb,
  route_evidence boolean NOT NULL DEFAULT false,
  -- No traffic or mobility source is loaded yet. Kept explicit so a later source can set it.
  mobility_evidence boolean NOT NULL DEFAULT false,
  -- Per radius: population percentile, place percentile, generator and supply percentile per business category.
  indicators jsonb NOT NULL DEFAULT '{}'::jsonb,
  computed_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (station_id, version_id)
);
CREATE INDEX location_profile_archetype_idx ON location_profile (version_id, archetype);

-- Outlets a brand declares as its own. Private to the brand's organisation (BR-039).
CREATE TABLE brand_outlet (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  brand_id uuid NOT NULL REFERENCES brand (id),
  name text NOT NULL CHECK (char_length(name) BETWEEN 2 AND 120),
  address text,
  longitude double precision NOT NULL CHECK (longitude BETWEEN 94 AND 142),
  latitude double precision NOT NULL CHECK (latitude BETWEEN -12 AND 7),
  origin text NOT NULL DEFAULT 'declared' CHECK (origin IN ('declared', 'import', 'fixture')),
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'removed')),
  is_synthetic boolean NOT NULL DEFAULT false,
  created_by uuid REFERENCES account (id),
  created_at timestamptz NOT NULL DEFAULT now(),
  removed_at timestamptz,
  CHECK ((status = 'removed') = (removed_at IS NOT NULL))
);
CREATE INDEX brand_outlet_brand_idx ON brand_outlet (brand_id) WHERE status = 'active';
CREATE INDEX brand_outlet_position_idx ON brand_outlet USING gist (point(longitude, latitude)) WHERE status = 'active';

-- Stations a person keeps for comparison on the map: the geographic shortlist.
CREATE TABLE saved_station (
  account_id uuid NOT NULL REFERENCES account (id) ON DELETE CASCADE,
  station_id uuid NOT NULL REFERENCES station (id) ON DELETE CASCADE,
  note text CHECK (char_length(note) <= 300),
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (account_id, station_id)
);

-- Versioned analysis parameters: thresholds, weights of the market reading, rubric numbers, fee
-- scenarios. None of them is policy. `label` says what a version is ('demo' until NFR approves one).
CREATE TABLE analysis_parameter (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  key text NOT NULL CHECK (key IN ('market', 'archetype', 'matching_rubric', 'format_bands', 'fee_scenarios', 'geo')),
  version_no integer NOT NULL CHECK (version_no > 0),
  params jsonb NOT NULL,
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'retired')),
  label text NOT NULL DEFAULT 'demo' CHECK (label IN ('demo', 'approved')),
  reason text NOT NULL CHECK (char_length(reason) BETWEEN 10 AND 1000),
  effective_from date NOT NULL DEFAULT CURRENT_DATE,
  published_by uuid REFERENCES account (id),
  published_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (key, version_no)
);
CREATE UNIQUE INDEX analysis_parameter_active_idx ON analysis_parameter (key) WHERE status = 'active';

CREATE INDEX station_point_idx ON station USING gist (point(longitude, latitude)) WHERE coordinate_state = 'ok';
