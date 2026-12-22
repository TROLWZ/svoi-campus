set local search_path=svoi,pg_catalog;
-- A post can go to one audience. Changing a profile never moves an old post.
alter table posts add column if not exists study_group text;
alter table posts add constraint post_audience check (
  study_group is null or (gid is null and length(trim(study_group)) between 1 and 30)
);
create index if not exists profiles_by_cohort on profiles(cohort, name);
create index if not exists study_group_posts on posts(study_group, created desc) where study_group is not null;
