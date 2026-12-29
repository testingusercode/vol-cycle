-- One row: the latest full tape. Refresh overwrites it.
-- The browser still polls every five minutes; this is what survives a restart.
create table if not exists cycle_store (
  id integer primary key,
  fetched_at bigint not null,
  payload text not null
);
